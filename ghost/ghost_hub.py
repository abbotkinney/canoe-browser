#!/usr/bin/env python3
"""
ghost_hub.py - Opportunistic Ghost-SDR hub (13-byte Ghost frames)

Bridges the stateless browser (index.html) to:
  * a local WebSocket          ws://localhost:8765   (same-machine browser)
  * a BLE Nordic-UART service  "GhostSDR-Node"       (needs `bless`, optional)
  * a TCP mesh                 :9009                 (LA <-> Chicago hub links)
  * Reticulum (RNS)            PLAIN "ghostsdr.chirp" (needs `rns`, optional)
  * the sdr-ghost transpolation hook (SdrGhost.transpolate_tx)

Reconstructed by Hark from the pasted draft: the paste lost unpack_frame,
SdrGhost, ReticulumBridge and the hub constructor, so those are rewritten here.

  pip install websockets rns bless      # rns and bless are optional
  python3 ghost_hub.py [--no-rns] [--no-ble] [--peer HOST:PORT ...]
"""
import argparse
import asyncio
import random
import struct
import zlib

import websockets

try:
    import RNS
except ImportError:          # Reticulum is optional
    RNS = None
try:
    from bless import BlessServer, GATTCharacteristicProperties, GATTAttributePermissions
except ImportError:          # BLE is optional
    BlessServer = None

# ==========================================
# 1. SHARED 13-BYTE GHOST PROTOCOL
#    flags(1) mod_hint(1: low nibble mod, high nibble frag idx) ttl(1) src_id(4) dst_id(4) crc16(2)  big-endian
# ==========================================
HEADER_FORMAT = "!BBBIIH"
HEADER_SIZE = 13
MAX_PAYLOAD_SIZE = 242

FLAG_PUBLIC_CHIRP = 0x01
FLAG_PRIVATE_ENC = 0x02
FLAG_MORE_FRAGS = 0x04
FLAG_CONTROL = 0x08          # handshake / key-exchange frames

NUS_SERVICE_UUID = "6e400001-b5a3-f393-e0a9-e50e24dcca9e"
NUS_TX_CHAR_UUID = "6e400002-b5a3-f393-e0a9-e50e24dcca9e"
NUS_RX_CHAR_UUID = "6e400003-b5a3-f393-e0a9-e50e24dcca9e"

assert struct.calcsize(HEADER_FORMAT) == HEADER_SIZE


def payload_crc16(payload: bytes) -> int:
    """Low 16 bits of CRC-32 over the payload (matches index.html)."""
    return zlib.crc32(payload) & 0xFFFF


def unpack_frame(raw: bytes):
    if len(raw) < HEADER_SIZE or len(raw) > HEADER_SIZE + MAX_PAYLOAD_SIZE:
        return None
    flags, mod_hint, ttl, src_id, dst_id, crc = struct.unpack(HEADER_FORMAT, raw[:HEADER_SIZE])
    payload = raw[HEADER_SIZE:]
    if payload_crc16(payload) != crc:
        return None
    return {"flags": flags, "mod_hint": mod_hint, "ttl": ttl, "src_id": src_id,
            "dst_id": dst_id, "crc": crc, "payload": payload}


def pack_frame(flags, mod_hint, ttl, src_id, dst_id, payload: bytes) -> bytes:
    return struct.pack(HEADER_FORMAT, flags, mod_hint, ttl, src_id, dst_id,
                       payload_crc16(payload)) + payload


# ==========================================
# 2. SDR-GHOST TRANSPOLATION HOOK
# ==========================================
MOD_TABLE = {1: {"sf": 7, "bw": 250_000, "cr": 5},     # fast chirp
             2: {"sf": 12, "bw": 125_000, "cr": 8}}    # deep range


class SdrGhost:
    """Replace transpolate_tx with real sdr-ghost math. Default is a loopback."""

    def __init__(self):
        self.modulator = None

    def register_modulator(self, func):
        """func(frame: bytes, params: dict) -> anything; may be async."""
        self.modulator = func

    async def transpolate_tx(self, frame: bytes, mod_hint: int):
        params = MOD_TABLE.get(mod_hint & 0x0F, MOD_TABLE[1])   # high nibble = fragment index
        if self.modulator:
            r = self.modulator(frame, params)
            if asyncio.iscoroutine(r):
                await r
        # --- PLUG YOUR SDR-GHOST CHIRP TRANSPOLATION HERE ---


# ==========================================
# 3. RETICULUM BRIDGE
# ==========================================
class ReticulumBridge:
    """Carries whole Ghost frames as RNS PLAIN packets on aspect ghostsdr.chirp.

    PLAIN packets reach the interfaces this node is attached to (e.g. a
    TCPClientInterface to a testnet hub or your own server). Reticulum does
    not route PLAIN packets multi-hop; for LA<->Chicago use a shared RNS
    TCP server or the hub's own --peer TCP mesh.
    """

    def __init__(self, on_rx, enabled=True):
        self.on_rx = on_rx
        self.loop = None
        self.out_dest = None
        if not (enabled and RNS):
            print("[RNS] Reticulum bridge off" + ("" if RNS else " (pip install rns)"))
            return
        RNS.Reticulum()
        self.in_dest = RNS.Destination(None, RNS.Destination.IN, RNS.Destination.PLAIN,
                                       "ghostsdr", "chirp")
        self.in_dest.set_packet_callback(self._rx)
        self.out_dest = RNS.Destination(None, RNS.Destination.OUT, RNS.Destination.PLAIN,
                                        "ghostsdr", "chirp")
        print("[RNS] Bridge up on aspect ghostsdr.chirp")

    def _rx(self, data, packet):
        if self.loop:
            self.loop.call_soon_threadsafe(self.on_rx, bytes(data))

    def broadcast_to_reticulum(self, frame: bytes):
        if self.out_dest is None:
            return
        try:
            RNS.Packet(self.out_dest, frame).send()
        except Exception as e:
            print(f"[RNS] send failed: {e}")


# ==========================================
# 4. HUB
# ==========================================
class OpportunisticGhostHub:
    def __init__(self, peers=None, use_rns=True, use_ble=True):
        self.peers = peers or []
        self.use_ble = use_ble
        self.tx_queue = asyncio.Queue()
        self.rx_queue = asyncio.Queue()
        self.ws_clients = set()
        self.peer_writers = set()
        self.seen_hashes = []
        self.ble_server = None
        self.sdr = SdrGhost()
        self.rns_bridge = ReticulumBridge(self._from_reticulum, enabled=use_rns)

    def _from_reticulum(self, frame: bytes):
        if unpack_frame(frame) and not self._is_duplicate(frame):
            self.rx_queue.put_nowait(frame)
            relayed = self._decrement_ttl(frame)
            if relayed:
                asyncio.ensure_future(self.broadcast_to_peers(relayed))

    def _is_duplicate(self, frame: bytes) -> bool:
        # hash header-minus-TTL + payload so relayed copies still dedupe
        h = zlib.crc32(frame[:2] + frame[3:])
        if h in self.seen_hashes:
            return True
        self.seen_hashes.append(h)
        if len(self.seen_hashes) > 1024:
            self.seen_hashes.pop(0)
        return False

    def _decrement_ttl(self, frame: bytes):
        p = unpack_frame(frame)
        if not p or p["ttl"] <= 1:
            return None
        return frame[:2] + bytes([p["ttl"] - 1]) + frame[3:]

    # --- TCP MESH (LA <-> CHICAGO DIRECT LINK) ---
    async def handle_tcp_peer(self, reader, writer):
        self.peer_writers.add(writer)
        try:
            while True:
                frame_len = struct.unpack("!H", await reader.readexactly(2))[0]
                frame = await reader.readexactly(frame_len)
                if unpack_frame(frame) and not self._is_duplicate(frame):
                    await self.rx_queue.put(frame)
                    self.rns_bridge.broadcast_to_reticulum(frame)
                    relayed = self._decrement_ttl(frame)
                    if relayed:
                        await self.broadcast_to_peers(relayed, exclude=writer)
        except Exception:
            pass
        finally:
            self.peer_writers.discard(writer)
            writer.close()

    async def connect_to_peers(self):
        connected = {}
        while True:
            for host, port in self.peers:
                w = connected.get((host, port))
                if w is not None and w in self.peer_writers:
                    continue           # still up, don't open a duplicate link
                try:
                    reader, writer = await asyncio.open_connection(host, port)
                    connected[(host, port)] = writer
                    asyncio.create_task(self.handle_tcp_peer(reader, writer))
                    print(f"[MESH] Linked to {host}:{port}")
                except Exception:
                    pass
            await asyncio.sleep(10)

    async def broadcast_to_peers(self, frame: bytes, exclude=None):
        pkt = struct.pack("!H", len(frame)) + frame
        for w in list(self.peer_writers):
            if w is not exclude:
                try:
                    w.write(pkt)
                    await w.drain()
                except Exception:
                    self.peer_writers.discard(w)

    # --- BLE & WEBSOCKET HANDLERS ---
    def on_ble_write(self, char, value: bytearray, **kwargs):
        self.tx_queue.put_nowait(bytes(value))

    async def ws_handler(self, websocket):
        self.ws_clients.add(websocket)
        print(f"[BROWSER] Stateless client connected ({len(self.ws_clients)} active)")
        try:
            async for msg in websocket:
                if isinstance(msg, bytes):
                    await self.tx_queue.put(msg)
        except Exception:
            pass
        finally:
            self.ws_clients.discard(websocket)

    # --- OUTBOUND & RETURN LOOPS ---
    async def tx_loop(self):
        while True:
            frame = await self.tx_queue.get()
            parsed = unpack_frame(frame)
            if parsed and not self._is_duplicate(frame):
                await self.sdr.transpolate_tx(frame, parsed["mod_hint"])
                self.rns_bridge.broadcast_to_reticulum(frame)
                await self.broadcast_to_peers(frame)
                await self.rx_queue.put(frame)
            self.tx_queue.task_done()

    async def rx_return_loop(self):
        while True:
            frame = await self.rx_queue.get()
            if unpack_frame(frame):
                await asyncio.sleep(random.uniform(0.01, 0.06))   # collision jitter
                if self.ble_server:
                    try:
                        char = self.ble_server.get_characteristic(NUS_RX_CHAR_UUID)
                        char.value = bytearray(frame)
                        self.ble_server.update_value(NUS_SERVICE_UUID, NUS_RX_CHAR_UUID)
                    except Exception:
                        pass
                if self.ws_clients:
                    await asyncio.gather(*(ws.send(frame) for ws in list(self.ws_clients)),
                                         return_exceptions=True)
            self.rx_queue.task_done()

    async def start_ble(self):
        if not (self.use_ble and BlessServer):
            print("[BLE] skipped" + ("" if BlessServer else " (pip install bless)"))
            return
        try:
            self.ble_server = BlessServer(name="GhostSDR-Node")
            self.ble_server.write_request_func = self.on_ble_write
            await self.ble_server.add_new_service(NUS_SERVICE_UUID)
            await self.ble_server.add_new_characteristic(
                NUS_SERVICE_UUID, NUS_TX_CHAR_UUID,
                GATTCharacteristicProperties.write | GATTCharacteristicProperties.write_without_response,
                None, GATTAttributePermissions.writeable)
            await self.ble_server.add_new_characteristic(
                NUS_SERVICE_UUID, NUS_RX_CHAR_UUID,
                GATTCharacteristicProperties.notify | GATTCharacteristicProperties.read,
                None, GATTAttributePermissions.readable)
            await self.ble_server.start()
            print("[BLE] Advertising as 'GhostSDR-Node'")
        except Exception as e:
            self.ble_server = None
            print(f"[BLE] Bluetooth radio skipped ({e}) - WebSocket & mesh still active.")

    async def start(self, tcp_port=9009, ws_port=8765, ws_host="localhost"):
        self.rns_bridge.loop = asyncio.get_running_loop()
        await self.start_ble()
        tcp_srv = await asyncio.start_server(self.handle_tcp_peer, "0.0.0.0", tcp_port)
        ws_srv = await websockets.serve(self.ws_handler, ws_host, ws_port)
        print(f"[HUB] Ready! WebSocket ws://{ws_host}:{ws_port} | TCP mesh :{tcp_port}")
        await asyncio.gather(tcp_srv.serve_forever(), ws_srv.wait_closed(),
                             self.connect_to_peers(), self.tx_loop(), self.rx_return_loop())


def main():
    ap = argparse.ArgumentParser(description="Ghost-SDR opportunistic hub")
    ap.add_argument("--peer", action="append", default=[], help="HOST:PORT of another hub (repeatable)")
    ap.add_argument("--tcp-port", type=int, default=9009)
    ap.add_argument("--ws-port", type=int, default=8765)
    ap.add_argument("--ws-host", default="localhost")
    ap.add_argument("--no-rns", action="store_true")
    ap.add_argument("--no-ble", action="store_true")
    a = ap.parse_args()
    peers = [(p.rsplit(":", 1)[0], int(p.rsplit(":", 1)[1])) for p in a.peer]
    hub = OpportunisticGhostHub(peers=peers, use_rns=not a.no_rns, use_ble=not a.no_ble)
    asyncio.run(hub.start(a.tcp_port, a.ws_port, a.ws_host))


if __name__ == "__main__":
    main()
