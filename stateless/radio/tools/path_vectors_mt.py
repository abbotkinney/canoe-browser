"""Meshtastic half of radio/path_vectors.json, built with Meshtastic's own Python protobufs
(pip install meshtastic), plus an independent Python decode of every codec vector.
Usage: python path_vectors_mt.py /tmp/codec_path.json /tmp/mc_path.json > ../path_vectors.json
"""
import json, sys, importlib.metadata as md
from meshtastic.protobuf import mesh_pb2

codec, mc = json.load(open(sys.argv[1])), json.load(open(sys.argv[2]))
CARRIERS = {0: "unknown", 1: "meshcore", 2: "meshtastic", 3: "sound", 4: "hub", 5: "canoe", 7: "gap"}

def py_decode(h):
    """Independent reader for lweb.path-record/1 (see stateless/PATH-RECORD.md)."""
    b = bytes.fromhex(h); assert b[0] >> 4 == 1 and not b[0] & 0x0C
    i, n, rec = 2, b[1], {"t0": None, "dropped": 0, "hops": []}
    if b[0] & 1: rec["dropped"] = b[i]; i += 1
    if b[0] & 2: rec["t0"] = int.from_bytes(b[i:i + 4], "big"); i += 4
    for _ in range(n):
        hb = b[i]; i += 1; L = ((hb >> 3) & 3) + 1; hop = {"carrier": CARRIERS[hb >> 5], "id": b[i:i + L].hex(), "tMs": None, "snr": None, "rssi": None}; i += L
        if hb & 4:
            v = s = 0
            while True:
                x = b[i]; i += 1; v |= (x & 127) << s; s += 7
                if not x & 128: break
            hop["tMs"] = v * 10
        if hb & 2: hop["snr"] = int.from_bytes(b[i:i + 1], "big", signed=True) / 4; i += 1
        if hb & 1: hop["rssi"] = int.from_bytes(b[i:i + 1], "big", signed=True); i += 1
        rec["hops"].append(hop)
    assert i == len(b), "trailing bytes"
    return rec

for name, v in codec["records"].items():
    got = py_decode(v["hex"])
    want = {"t0": v["t0"], "dropped": v["dropped"], "hops": v["hops"]}
    assert got == want, (name, got, want)

def from_radio(i, **kw):
    frm = kw.pop("frm")
    mp = mesh_pb2.MeshPacket(**kw); setattr(mp, "from", frm)
    return mesh_pb2.FromRadio(id=i, packet=mp).SerializeToString().hex()

WLA, DRAW, METRO, KILLNET, REQ = 1028937881, 1080879680, 1835919893, 1977729468, 0x11223344
batch = bytes.fromhex(codec["batches"]["meshtastic"]["batch"])
mt = {
  "relayed_1hop": from_radio(11, frm=WLA, to=0xFFFFFFFF, channel=0, id=0x0101, rx_time=1798000000, rx_snr=6.25, rx_rssi=-101, hop_limit=2, hop_start=3,
                             relay_node=DRAW & 0xFF, decoded=mesh_pb2.Data(portnum=1, payload=b"hi")),
  "relayed_3hop": from_radio(12, frm=WLA, to=0xFFFFFFFF, id=0x0102, rx_snr=-4.5, rx_rssi=-117, hop_limit=4, hop_start=7, relay_node=DRAW & 0xFF,
                             decoded=mesh_pb2.Data(portnum=67, payload=b"\x08\x01")),
  "direct": from_radio(13, frm=METRO, to=0xFFFFFFFF, id=0x0103, rx_snr=11.0, rx_rssi=-80, hop_limit=3, hop_start=3, decoded=mesh_pb2.Data(portnum=1, payload=b"x")),
  "old_firmware": from_radio(14, frm=METRO, to=0xFFFFFFFF, id=0x0104, hop_limit=3, decoded=mesh_pb2.Data(portnum=1, payload=b"x")),
  "traceroute_response": from_radio(15, frm=METRO, to=REQ, id=0x0105, rx_snr=3.0, rx_rssi=-109, hop_limit=5, hop_start=7, relay_node=KILLNET & 0xFF,
      decoded=mesh_pb2.Data(portnum=70, request_id=0x0BADF00D, payload=mesh_pb2.RouteDiscovery(route=[WLA, DRAW], snr_towards=[24, -8, -128],
                                                                                                  route_back=[KILLNET], snr_back=[12, 20]).SerializeToString())),
  "lweb_private": from_radio(16, frm=WLA, to=0xFFFFFFFF, id=0x0106, rx_snr=2.25, rx_rssi=-112, hop_limit=2, hop_start=3, relay_node=DRAW & 0xFF,
                             decoded=mesh_pb2.Data(portnum=256, payload=batch)),
}
out = {"schema": "lweb.path-vectors/1",
       "source": f"path records: radio/path-record.js, re-decoded by an independent Python reader; Meshtastic: meshtastic {md.version('meshtastic')} protobufs; MeshCore: {mc['source']}",
       "codec": codec, "meshcore": mc,
       "meshtastic": {"nodes": {"WLA": WLA, "DRAW": DRAW, "METRO": METRO, "KILLNET": KILLNET, "REQUESTER": REQ}, "fromradio": mt}}
print(json.dumps(out, indent=1))
