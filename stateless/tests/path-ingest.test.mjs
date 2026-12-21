import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import * as I from "../radio/path-ingest.js";
import * as PR from "../radio/path-record.js";
import { makeCodex } from "../radio/codex.js";
import * as MT from "../radio/meshtastic.js";

// Synthetic packets in the real formats: MeshCore bytes parsed by meshcore.js, Meshtastic bytes
// serialized by Meshtastic's protobufs (radio/tools/). Node ids are real SoCal snapshot nodes.
const read = p => fs.readFileSync(new URL(p, import.meta.url), "utf8");
const V = JSON.parse(read("../radio/path_vectors.json")), snap = JSON.parse(read("../socal/socal-topology.json"));
const table = JSON.parse(read("../radio/codex.json"));
const hex = u => Buffer.from(u).toString("hex"), bin = h => Uint8Array.from(Buffer.from(h, "hex"));
const SELF = Uint8Array.of(0xca, 0x0e, 0x51, 0x7a), NOW = 1798000000000;
const resolver = I.makeResolver(snap.nodes);

test("MeshCore raw packets parse exactly as meshcore.js parses them", () => {
  for (const [name, v] of Object.entries(V.meshcore.packets)) {
    const p = I.parseMeshCorePacket(bin(v.raw));
    assert.deepEqual({ routeType: p.routeType, payloadType: p.payloadType, pathLen: p.pathLen, hashSize: p.hashSize, hashCount: p.hashCount,
      path: p.path.map(hex), payload: hex(p.payload), transport: p.transport },
      { routeType: v.routeType, payloadType: v.payloadType, pathLen: v.pathLen, hashSize: v.hashSize, hashCount: v.hashCount, path: v.path, payload: v.payload, transport: v.transport }, name);
    if (v.advertPub) assert.equal(hex(p.payload.slice(0, 32)), v.advertPub);
  }
  assert.equal(I.parseMeshCorePacket(bin("11ff00")), null);                 // hash size 4 is reserved
  assert.equal(I.parseMeshCorePacket(bin("1103daec")), null);               // path runs past the end
});

test("MeshCore companion pushes (0x88 rx log, 0x1b channel data, 0x89 trace) match meshcore.js", () => {
  const P = V.meshcore.pushes;
  for (const k of ["rx_advert", "rx_grp"]) { const r = I.parseRxLog(bin(P[k].frame)); assert.deepEqual([r.snr, r.rssi, hex(r.raw)], [P[k].lastSnr, P[k].lastRssi, P[k].raw]); }
  const c = I.parseChannelDataRecv(bin(P.channel_data.frame));
  assert.deepEqual([c.snr, c.channel, c.pathLen, c.dataType, hex(c.payload)], [P.channel_data.snr, P.channel_data.channel, P.channel_data.pathLen, P.channel_data.dataType, P.channel_data.data]);
  const t = I.parseTraceData(bin(P.trace.frame));
  assert.deepEqual([t.pathLen, t.flags, t.tag, t.auth, t.hashes.map(hex).join(""), t.snrs, t.lastSnr],
    [P.trace.pathLen, P.trace.flags, P.trace.tag, P.trace.authCode, P.trace.pathHashes, P.trace.pathSnrs, P.trace.lastSnr]);
});

test("a heard MeshCore advert becomes a path: origin key prefix, repeaters in order, then us", () => {
  const rx = I.parseRxLog(bin(V.meshcore.pushes.rx_advert.frame)), r = I.recordFromMeshCore(rx, { self: SELF, now: NOW });
  assert.equal(r.kind, "mc-advert");
  assert.deepEqual(r.record.hops.map(h => [h.carrier, hex(h.id)]), [["meshcore", "1f98cc82"], ["meshcore", "da"], ["meshcore", "ec"], ["meshcore", "b6"], ["canoe", "ca0e517a"]]);
  assert.deepEqual([r.record.hops.at(-1).snr, r.record.hops.at(-1).rssi], [-2.5, -93]);
  const res = resolver.resolvePath(r.record.hops);
  assert.deepEqual(res.map(x => x.id), ["mc:1f98cc82f499ca0d", "mc:da5cc0717d70ce3c", "mc:ec05915e97aa56c8", "mc:b6ff871e40b6926a", null]);
  assert.deepEqual(res.map(x => x.how), ["unique", "nearest of 3", "unique", "nearest of 4", "unlisted"]);
  // direct packets list hops still to go: never turned into edges
  assert.equal(I.recordFromMeshCore(I.parseRxLog(Uint8Array.from([0x88, 0, 0, ...bin(V.meshcore.packets.txt_direct.raw)])), { self: SELF, now: NOW }).record, null);
});

test("MeshCoreIngest pairs a #lweb datagram with the raw packet logged before it (2-byte hashes)", () => {
  const got = [], ing = new I.MeshCoreIngest({ self: SELF, channelHash: V.meshcore.lweb_channel_hash, onpath: r => got.push(r) });
  ing.push(bin(V.meshcore.pushes.rx_grp.frame), NOW);
  const d = ing.push(bin(V.meshcore.pushes.channel_data.frame), NOW + 300);
  assert.equal(d.kind, "mc-lweb"); assert.deepEqual(d.carrierHops.map(h => hex(h.id)), ["46f3", "06c6"]); assert.deepEqual(d.q, { snr: 7, rssi: -75 });
  assert.equal(got.length, 1); assert.equal(got[0].kind, "mc-grp_data");
  const res = resolver.resolvePath(d.carrierHops); assert.deepEqual(res.map(x => x.id), ["mc:46f3e549c8e88f63", "mc:06c645347f361e12"]);
  // without the raw log, only the hop count is known: a gap
  const lone = new I.MeshCoreIngest({ self: SELF }).push(bin(V.meshcore.pushes.channel_data.frame), NOW);
  assert.deepEqual(lone.carrierHops.map(h => [h.carrier, h.id[0]]), [["gap", 2]]);
});

test("Meshtastic FromRadio: hop_start/hop_limit/relay_node/rx_snr/rx_rssi read from protobuf bytes", () => {
  const F = V.meshtastic.fromradio, N = V.meshtastic.nodes;
  const p = I.decodeFromRadioFull(bin(F.relayed_1hop)).packet;
  assert.deepEqual({ from: p.from, hopStart: p.hopStart, hopLimit: p.hopLimit, relay: p.relayNode, snr: p.rxSnr, rssi: p.rxRssi },
    { from: N.WLA, hopStart: 3, hopLimit: 2, relay: N.DRAW & 255, snr: 6.25, rssi: -101 });
  // the vendored adapter reads the same bytes the same way for the fields it knows
  const q = MT.decodeFromRadio(bin(F.relayed_1hop)).packet; assert.deepEqual([q.from, q.portnum], [p.from, p.decoded.portnum]);
  const r1 = I.recordFromMeshtastic(p, { self: SELF, now: NOW });
  assert.deepEqual(r1.record.hops.map(h => [h.carrier, hex(h.id)]), [["meshtastic", N.WLA.toString(16).padStart(8, "0")], ["meshtastic", "40"], ["canoe", "ca0e517a"]]);
  const r3 = I.recordFromMeshtastic(I.decodeFromRadioFull(bin(F.relayed_3hop)).packet, { self: SELF, now: NOW });
  assert.deepEqual(r3.record.hops.map(h => h.carrier === "gap" ? "gap" + h.id[0] : h.carrier), ["meshtastic", "gap2", "meshtastic", "canoe"]);
  const rd = I.recordFromMeshtastic(I.decodeFromRadioFull(bin(F.direct)).packet, { self: SELF, now: NOW });
  assert.deepEqual([rd.hopsTaken, rd.record.hops.length], [0, 2]);
  const ro = I.recordFromMeshtastic(I.decodeFromRadioFull(bin(F.old_firmware)).packet, { self: SELF, now: NOW });
  assert.equal(ro.hopsTaken, null); assert.equal(ro.record.hops[1].carrier, "gap");
});

test("a traceroute RESPONSE we received gives both directions with per-hop SNR (-128 = unknown)", () => {
  const F = V.meshtastic.fromradio, N = V.meshtastic.nodes, p = I.decodeFromRadioFull(bin(F.traceroute_response)).packet;
  const rd = I.decodeRouteDiscovery(p.decoded.payload);
  assert.deepEqual(rd, { route: [N.WLA, N.DRAW], snrTowards: [24, -8, -128], routeBack: [N.KILLNET], snrBack: [12, 20] });
  const [to, back] = I.recordsFromTraceroute(p, { now: NOW });
  assert.deepEqual(to.record.hops.map(h => h.snr), [null, 6, -2, null]);
  const ids = h => ((h.id[0] << 24) | (h.id[1] << 16) | (h.id[2] << 8) | h.id[3]) >>> 0;
  assert.deepEqual(to.record.hops.map(ids), [N.REQUESTER, N.WLA, N.DRAW, N.METRO]);
  assert.deepEqual(back.record.hops.map(ids), [N.METRO, N.KILLNET, N.REQUESTER]);
});

test("an L-Web batch on Meshtastic port 256: carried record + last leg + us", () => {
  const p = I.decodeFromRadioFull(bin(V.meshtastic.fromradio.lweb_private)).packet;
  assert.equal(p.decoded.portnum, I.PRIVATE_APP);
  const codex = makeCodex(PR.withPathProfile(table)), u = PR.unpackBatch(codex, p.decoded.payload);
  assert.equal(u.frames.length, V.codec.batches.meshtastic.frames_sent);
  const leg = I.recordFromMeshtastic(p, { self: SELF, now: NOW }).record.hops.slice(1, -1);
  const merged = I.mergeCarried(u.record, leg, leg.length ? PR.hop({ carrier: "canoe", id: SELF, tMs: 3000 }) : null);
  assert.deepEqual(merged.hops.map(h => h.carrier), ["canoe", "meshcore", "meshcore", "meshcore", "canoe", "meshtastic", "canoe"]);
  assert.ok(PR.recordSize(merged) < 233);
});

test("ObservedGraph: observed edges with count and timestamps; gaps and unlisted hops never make edges", () => {
  const g = new I.ObservedGraph(resolver);
  const adv = I.recordFromMeshCore(I.parseRxLog(bin(V.meshcore.pushes.rx_advert.frame)), { self: SELF, now: NOW });
  g.add({ record: adv.record, kind: adv.kind, when: NOW }); g.add({ record: adv.record, kind: adv.kind, when: NOW + 60e3 });
  const F = V.meshtastic.fromradio;
  for (const r of I.recordsFromTraceroute(I.decodeFromRadioFull(bin(F.traceroute_response)).packet, { now: NOW })) g.add({ record: r.record, kind: r.kind, when: NOW });
  g.add({ record: I.recordFromMeshtastic(I.decodeFromRadioFull(bin(F.relayed_3hop)).packet, { self: SELF, now: NOW }).record, when: NOW });
  const E = g.edgeList(), key = e => e.a + "|" + e.b;
  assert.deepEqual(E.map(key).sort(), ["mc:1f98cc82f499ca0d|mc:da5cc0717d70ce3c", "mc:b6ff871e40b6926a|mc:ec05915e97aa56c8", "mc:da5cc0717d70ce3c|mc:ec05915e97aa56c8",
    "mt:1028937881|mt:1080879680", "mt:1080879680|mt:1835919893", "mt:1835919893|mt:1977729468"].sort());
  const e = E.find(x => x.a === "mc:1f98cc82f499ca0d");
  assert.deepEqual([e.grade, e.count, e.first_seen, e.seen, e.source], ["observed", 2, NOW / 1000, NOW / 1000 + 60, "canoe-rx"]);
  assert.ok(e.km > 0 && e.km < 40);
  assert.equal(g.packets.length, 5); assert.equal(g.packets[0].kind, "packet");
});
