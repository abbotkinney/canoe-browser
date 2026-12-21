// MeshCore half of radio/path_vectors.json. Builds raw over-the-air packets and companion push
// frames in the real formats, then lets meshcore.js (clone meshcore-dev/meshcore.js to /tmp/mcjs)
// parse them; its parse is stored as the expected value our ingest must match.
// Usage: node path_vectors_mc.mjs > /tmp/mc_path.json
import Packet from "/tmp/mcjs/src/packet.js";
import Connection from "/tmp/mcjs/src/connection/connection.js";
import { createHash } from "node:crypto";
const hx = b => Buffer.from(b).toString("hex"), bx = h => Uint8Array.from(Buffer.from(h, "hex"));
const pub = prefix => { const k = new Uint8Array(32); k.set(bx(prefix)); for (let i = prefix.length / 2; i < 32; i++) k[i] = (i * 37) & 255; return k; };
const out = { source: "meshcore.js " + JSON.parse((await import("node:fs")).readFileSync("/tmp/mcjs/package.json", "utf8")).version + " Packet.fromBytes / Connection.onFrameReceived", packets: {}, pushes: {} };

// 1) ADVERT, FLOOD, 1-byte path hashes: origin Papa Het RPT West (1f98cc82...), repeaters da, ec, b6
const advertPayload = Uint8Array.from([...pub("1f98cc82f499ca0d"), 0x00, 0x2f, 0x48, 0x6b, ...new Uint8Array(64).fill(0x5a), 0x82, ...new TextEncoder().encode("Papa Het")]);
const advert = Uint8Array.from([0x11, 0x03, 0xda, 0xec, 0xb6, ...advertPayload]);
// 2) GRP_DATA, FLOOD, 2-byte path hashes (path_len = 1<<6 | 2): Marina 41 (46f3) then SOTA (06c6); channel hash of #lweb
const secret = createHash("sha256").update("#lweb").digest().subarray(0, 16), chHash = createHash("sha256").update(secret).digest()[0];
const grp = Uint8Array.from([0x19, 0x42, 0x46, 0xf3, 0x06, 0xc6, chHash, 0x12, 0x34, ...new Uint8Array(32).fill(0xc3)]);
// 3) TXT_MSG, TRANSPORT_FLOOD (codes 0x1234, 0xbeef), 1 hop 0x3c
const tflood = Uint8Array.from([0x08, 0x34, 0x12, 0xef, 0xbe, 0x01, 0x3c, 0x99, 0x88, 0x77, 0x66, 0x55]);
// 4) TXT_MSG, DIRECT, 2 hops still to go (not hops taken)
const direct = Uint8Array.from([0x0a, 0x02, 0x51, 0x19, 0x99, 0x88, 0x77, 0x66]);
for (const [name, raw] of Object.entries({ advert_flood_1b: advert, grp_data_flood_2b: grp, txt_transport_flood: tflood, txt_direct: direct })) {
  const p = Packet.fromBytes(raw);
  out.packets[name] = { raw: hx(raw), routeType: p.route_type, payloadType: p.payload_type, pathLen: p.pathLen, hashSize: p.getPathHashSize(),
    hashCount: p.getPathHashCount(), path: p.getPathHashes().map(hx), payload: hx(p.payload), transport: p.transportCode1 === null ? null : [p.transportCode1, p.transportCode2],
    advertPub: p.payload_type === 4 ? hx(p.parsePayloadTypeAdvert().public_key) : null };
}
out.lweb_channel_hash = chHash;
// companion pushes parsed by meshcore.js
const c = new Connection(), got = {}; for (const code of [0x88, 0x89, 27]) c.on(code, e => (got[code] = e));
const rx1 = Uint8Array.from([0x88, 0xf6 /* -2.5 dB */, 0xa3 /* -93 dBm */, ...advert]);
const rx2 = Uint8Array.from([0x88, 0x1c /* 7 dB */, 0xb5 /* -75 dBm */, ...grp]);
c.onFrameReceived(rx1); await new Promise(r => setTimeout(r, 5)); out.pushes.rx_advert = { frame: hx(rx1), lastSnr: got[0x88].lastSnr, lastRssi: got[0x88].lastRssi, raw: hx(got[0x88].raw) };
c.onFrameReceived(rx2); await new Promise(r => setTimeout(r, 5)); out.pushes.rx_grp = { frame: hx(rx2), lastSnr: got[0x88].lastSnr, lastRssi: got[0x88].lastRssi, raw: hx(got[0x88].raw) };
// CHANNEL_DATA_RECV for the same #lweb datagram: path_len byte 0x42 copied from the packet
const L = Uint8Array.from([0x01, 0x0d, ...new Uint8Array(13).fill(0x2a)]);
const cd = Uint8Array.from([27, 0x1c, 0, 0, 3, 0x42, 0x4c, 0xff, L.length, ...L]);
c.onFrameReceived(cd); await new Promise(r => setTimeout(r, 5));
out.pushes.channel_data = { frame: hx(cd), snr: got[27].snr, channel: got[27].channelIdx, pathLen: got[27].pathLen, dataType: got[27].dataType, data: hx(got[27].data) };
// TRACE_DATA (flags 0 = 1-byte hashes): hops ec, b6; per-hop SNR 6.25, -3.5; final 4.0
const tr = Uint8Array.from([0x89, 0, 2, 0, 0x78, 0x56, 0x34, 0x12, 0x01, 0, 0, 0, 0xec, 0xb6, 25, 0xf2, 16]);
c.onFrameReceived(tr); await new Promise(r => setTimeout(r, 5));
const t = got[0x89];
out.pushes.trace = { frame: hx(tr), pathLen: t.pathLen, flags: t.flags, tag: t.tag, authCode: t.authCode, pathHashes: hx(t.pathHashes), pathSnrs: Array.from(t.pathSnrs, v => ((v << 24) >> 24) / 4), lastSnr: t.lastSnr };
console.log(JSON.stringify(out));
