import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { MeshtasticAdapter } from "../radio/meshtastic.js";
import { MeshCoreAdapter } from "../radio/meshcore.js";
import { attachPathRecords } from "../radio/path-carry.js";
import * as PR from "../radio/path-record.js";
import { decodeFromRadioFull } from "../radio/path-ingest.js";

// Loopback only: what one adapter writes to its radio is handed to another adapter as if the
// radio had received it. No radio, no air. Proves every batch Canoe sends or relays carries a
// record, that relays append themselves, and that batches stay inside the carrier MTU.
const table = JSON.parse(fs.readFileSync(new URL("../radio/codex.json", import.meta.url)));
const frames = n => Array.from({ length: n }, (_, i) => Uint8Array.from({ length: 13 }, (_, j) => (i * 7 + j) & 255));
const A = Uint8Array.of(0xaa, 0, 0, 1), B = Uint8Array.of(0xbb, 0, 0, 2), C = Uint8Array.of(0xcc, 0, 0, 3);
const settle = () => new Promise(r => setTimeout(r, 250));

function rig(Kind, self, onpath, extra = {}) {
  const a = new Kind({ codexTable: table }); a.up = true; a.minGapMs = 0; a.channel = extra.channel ?? 0; a.out = []; a.write = f => { a.out.push(f); return Promise.resolve(); }; a.got = [];
  a.onframe = f => a.got.push(f);
  return attachPathRecords(a, { codexTable: table, self, onpath, now: () => 1798000000500 + (extra.dt || 0) });
}
const toFromRadio = toRadio => { // ToRadio{packet=1} -> FromRadio{packet=2} with hop_start=3, hop_limit=2 appended to the MeshPacket
  let i = 1, n = 0, s = 0, x; do { x = toRadio[i++]; n |= (x & 127) << s; s += 7; } while (x & 128);
  const mp = [...toRadio.slice(i, i + n), 0x78, 3, 0x48, 2];
  const len = []; let m = mp.length; while (m > 127) { len.push((m & 127) | 128); m >>= 7; } len.push(m);
  return Uint8Array.from([0x12, ...len, ...mp]);
};

test("Meshtastic: send attaches an origin record; the receiver sees carried + carrier + itself; relay appends", async () => {
  const paths = [];
  const tx = rig(MeshtasticAdapter, A, () => {}), rx = rig(MeshtasticAdapter, B, (f, r) => paths.push(r), { dt: 1200 });
  tx.send(frames(20)); await settle();
  assert.equal(tx.out.length, 2);                                           // 20 frames need two batches next to the record
  for (const w of tx.out) assert.ok(decodeFromRadioFull(toFromRadio(w)).packet.decoded.payload.length <= 233);   // Data.payload limit
  for (const w of tx.out) rx._fromRadio(toFromRadio(w));
  assert.equal(rx.got.length, 20); assert.equal(paths.length, 2);
  assert.deepEqual(paths[0].hops.map(h => h.carrier), ["canoe", "gap", "canoe"]); // hop_start 3, hop_limit 2 but relay_node unset: one hop the carrier did not name
  assert.deepEqual(Array.from(paths[0].hops[0].id), Array.from(A)); assert.deepEqual(Array.from(paths[0].hops.at(-1).id), Array.from(B));
  rx.relay(frames(3), paths[0]); await settle();
  const relayed = rx.out.at(-1), cx = rig(MeshtasticAdapter, C, (f, r) => paths.push(r), { dt: 2500 });
  cx._fromRadio(toFromRadio(relayed));
  assert.deepEqual(paths.at(-1).hops.map(h => h.carrier === "gap" ? "gap" : Array.from(h.id)[0]), [0xaa, "gap", 0xbb, "gap", 0xcc]);   // A, hidden hop, B (received + relayed), hidden hop, C
});

test("MeshCore: #lweb datagrams carry the record and stay within 165 bytes", async () => {
  const paths = [], tx = rig(MeshCoreAdapter, A, () => {}, { channel: 3 }), rx = rig(MeshCoreAdapter, B, (f, r) => paths.push(r), { channel: 3, dt: 900 });
  tx.send(frames(15)); await settle();
  assert.equal(tx.out.length, 2);
  for (const w of tx.out) {
    assert.equal(w[0], 0x3e); const payload = w.subarray(5); assert.ok(payload.length <= 165);
    rx._frame(Uint8Array.from([0x1b, 0x18, 0, 0, 3, 2, 0x4c, 0xff, payload.length, ...payload]));   // heard after 2 repeaters
  }
  assert.equal(rx.got.length, 15);
  assert.deepEqual(paths[0].hops.map(h => h.carrier === "gap" ? "gap" + h.id[0] : h.carrier), ["canoe", "gap2", "canoe"]);
  assert.equal(paths[0].hops.at(-1).snr, 6);
  assert.equal(PR.decode(PR.encode(paths[0])).hops.length, 3);
});
