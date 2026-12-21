import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import * as PR from "../radio/path-record.js";
import { makeCodex } from "../radio/codex.js";

const V = JSON.parse(fs.readFileSync(new URL("../radio/path_vectors.json", import.meta.url)));
const table = JSON.parse(fs.readFileSync(new URL("../radio/codex.json", import.meta.url)));
const hex = u => Buffer.from(u).toString("hex"), bin = h => Uint8Array.from(Buffer.from(h, "hex"));
const C = V.codec;
const view = r => ({ t0: r.t0, dropped: r.dropped, hops: r.hops.map(h => ({ carrier: h.carrier, id: hex(h.id), tMs: h.tMs, snr: h.snr, rssi: h.rssi })) });

test("shared vectors: every record decodes to the stated hops and re-encodes to the same bytes", () => {
  for (const [name, v] of Object.entries(C.records)) {
    const r = PR.decode(bin(v.hex));
    assert.deepEqual(view(r), { t0: v.t0, dropped: v.dropped, hops: v.hops }, name);
    assert.equal(hex(PR.encode(r)), v.hex, name);
    assert.equal(PR.recordSize(r), v.hex.length / 2, name);
  }
});

test("invalid records are refused with a code, never half-read", () => {
  const want = { bad_version: "ERR_VERSION", truncated_hop: "ERR_TRUNCATED", trailing: "ERR_TRAILING", reserved_flags: "ERR_FLAGS", bad_time: "ERR_TIME" };
  for (const [k, h] of Object.entries(C.invalid)) assert.throws(() => PR.decode(bin(h)), e => e.code === want[k], k);
  assert.throws(() => PR.hop({ carrier: "meshcore", id: [] }), e => e.code === "ERR_ID_LENGTH");
  assert.throws(() => PR.hop({ carrier: "meshcore", id: [1, 2, 3, 4, 5] }), e => e.code === "ERR_ID_LENGTH");
  assert.throws(() => PR.hop({ carrier: "carrier-pigeon", id: [1] }), e => e.code === "ERR_CARRIER");
});

test("SNR/RSSI/time quantization: quarter dB, whole dBm, 10 ms; clamped to int8", () => {
  const h = PR.hop({ carrier: "meshtastic", id: [9], tMs: 1234, snr: 7.3, rssi: -150 });
  assert.deepEqual([h.tMs, h.snr, h.rssi], [1230, 7.25, -128]);
  const r = PR.decode(PR.encode(PR.makeRecord({ t0: 1, hops: [h] })));
  assert.deepEqual([r.hops[0].tMs, r.hops[0].snr, r.hops[0].rssi], [1230, 7.25, -128]);
});

test("relays append themselves; over budget the oldest middle hops drop, origin and newest stay", () => {
  let r = PR.makeRecord({ t0: 1798000000, hops: [{ carrier: "canoe", id: [1, 2, 3, 4], tMs: 0 }] });
  const budget = PR.budgetFor("meshcore", 1);
  for (let k = 0; k < 60; k++) r = PR.appendHop(r, { carrier: "canoe", id: [k, k, k, k], tMs: 1000 * (k + 1), snr: 5, rssi: -90 }, { budget });
  assert.ok(PR.recordSize(r) <= budget);
  assert.deepEqual(Array.from(r.hops[0].id), [1, 2, 3, 4]);
  assert.deepEqual(Array.from(r.hops.at(-1).id), [59, 59, 59, 59]);
  assert.equal(r.dropped + r.hops.length, 61);
  const d = PR.decode(PR.encode(r));
  assert.equal(d.dropped, r.dropped);
});

test("hops per MTU (record next to one RP-13 frame) match the numbers in PATH-RECORD.md", () => {
  const n = (carrier, sample) => PR.hopsThatFit(PR.budgetFor(carrier, 1), sample);
  const canoe = { carrier: "canoe", id: [1, 2, 3, 4], tMs: 2000, snr: 5, rssi: -90 };          // 9 B: relay Canoe, full stamp (2-byte time)
  const mc1 = { carrier: "meshcore", id: [1] };                                                // 2 B: repeater hash from the path field
  const mc1q = { carrier: "meshcore", id: [1], tMs: 2000, snr: 5, rssi: -90 };                 // 6 B
  const mt4 = { carrier: "meshtastic", id: 0x12345678, tMs: 2000, snr: 5, rssi: -90 };          // 9 B
  assert.deepEqual([PR.budgetFor("meshcore", 1), PR.budgetFor("meshtastic", 1)], [147, 215]);
  assert.deepEqual([PR.hopSize(PR.hop(canoe)), PR.hopSize(PR.hop(mc1)), PR.hopSize(PR.hop(mc1q)), PR.hopSize(PR.hop(mt4))], [9, 2, 6, 9]);
  assert.deepEqual({ canoe: n("meshcore", canoe), mc1: n("meshcore", mc1), mc1q: n("meshcore", mc1q) }, { canoe: 15, mc1: 70, mc1q: 23 });
  assert.deepEqual({ canoe: n("meshtastic", canoe), mt4: n("meshtastic", mt4), mc1q: n("meshtastic", mc1q) }, { canoe: 23, mt4: 23, mc1q: 34 });
  // a full 11-frame MeshCore batch leaves 7 B: origin stamp only
  assert.equal(PR.budgetFor("meshcore", 11), 7);
});

test("codex: the record rides as the last item; batches stay inside the carrier MTU", () => {
  const codex = makeCodex(PR.withPathProfile(table)), frames = C.batches.frames.map(bin);
  for (const carrier of ["meshcore", "meshtastic"]) {
    const v = C.batches[carrier], p = PR.packBatch(codex, frames, PR.decode(bin(v.record)), carrier);
    assert.equal(hex(p.batch), v.batch); assert.equal(p.sent, v.frames_sent); assert.ok(p.batch.length <= v.mtu);
    const u = PR.unpackBatch(codex, p.batch);
    assert.deepEqual(u.frames.map(hex), C.batches.frames.slice(0, p.sent)); assert.equal(hex(PR.encode(u.record)), v.record);
  }
  // an older decoder (codex table without path/1) still gets every frame, then stops at the unknown profile
  const old = makeCodex(table).decode(bin(C.batches.meshcore.batch));
  assert.equal(old.error, "UNKNOWN_PROFILE");
  assert.equal(old.items.filter(i => i.profile === "rp13-v1").length, C.batches.meshcore.frames_sent);
});

test("base64url form used by lweb:// path addresses round-trips", () => {
  for (const v of Object.values(C.records)) assert.equal(hex(PR.fromB64url(PR.toB64url(bin(v.hex)))), v.hex);
  assert.throws(() => PR.fromB64url("not/base64"), e => e.code === "ERR_SYNTAX");
});
