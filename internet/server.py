#!/usr/bin/env python3
"""Canoe RP13 internet/LAN WebSocket relay. Experimental echo/broadcast only."""
import argparse
import asyncio
import time
from websockets.asyncio.server import serve

FRAME_SIZE = 13
MAX_CLIENTS = 32
MAX_RATE = 20

def validate_frame(message):
    if not isinstance(message, bytes) or len(message) != FRAME_SIZE:
        raise ValueError("expected exactly one 13-byte binary RP13 frame")
    if message[0] >> 4 not in (1, 2, 3):
        raise ValueError("unsupported RP13 mode")
    return message

class Relay:
    def __init__(self):
        self.clients = set()
        self.last_send = {}

    async def handler(self, ws):
        if len(self.clients) >= MAX_CLIENTS:
            await ws.close(code=1013, reason="relay full")
            return
        self.clients.add(ws)
        self.last_send[ws] = 0.0
        try:
            async for message in ws:
                try:
                    validate_frame(message)
                except ValueError as exc:
                    code = 1003 if not isinstance(message, bytes) or len(message) != FRAME_SIZE else 1008
                    await ws.close(code=code, reason=str(exc))
                    break
                now = time.monotonic()
                if now - self.last_send[ws] < 1.0 / MAX_RATE:
                    await ws.close(code=1008, reason="rate limit")
                    break
                self.last_send[ws] = now
                # Lab echo/broadcast: frame bytes are forwarded unchanged.
                stale = []
                for peer in tuple(self.clients):
                    try:
                        await peer.send(message)
                    except Exception:
                        stale.append(peer)
                for peer in stale:
                    self.clients.discard(peer)
                    self.last_send.pop(peer, None)
        finally:
            self.clients.discard(ws)
            self.last_send.pop(ws, None)

async def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--host", default="127.0.0.1", help="bind address; use 0.0.0.0 only on a trusted LAN")
    parser.add_argument("--port", type=int, default=8765)
    args = parser.parse_args()
    relay = Relay()
    async with serve(relay.handler, args.host, args.port, max_size=FRAME_SIZE, max_queue=8, ping_interval=20, ping_timeout=20):
        print(f"Canoe RP13 lab relay listening on ws://{args.host}:{args.port}")
        print("WARNING: no identity, authentication, encryption, persistence, or internet-grade abuse controls.")
        await asyncio.Future()

if __name__ == "__main__":
    asyncio.run(main())
