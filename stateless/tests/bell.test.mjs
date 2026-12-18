import test from "node:test";
import assert from "node:assert/strict";
import { Asker, Responder, sigil, isSigil, MAX_BYTES } from "../bell/bell.js";

function air(nodes) {
  const log = [];
  const send = (frames, now, src) => { const q = frames.map(f => [f, src]);
    while (q.length) { const [f, s] = q.shift(); log.push(f);
      for (const n of nodes) if (n !== s) for (const g of n.hear(f, now)) q.push([g, n]); } };
  return { send, log };
}
async function mesh() {
  const a = new Asker(100), have = new Responder(201), none = new Responder(202), mute = new Responder(203, { mute: true });
  const m = air([a, have, none, mute]);
  for (const r of [have, none, mute]) m.send(r.beacon(), 10, r);
  return { a, have, none, mute, m };
}
const enc = new TextEncoder();

test("sigils are stable 6-char Crockford fingerprints, same as Python", async () => {
  assert.equal(await sigil(enc.encode("Venice Beach mesh says hi. Sigils all the way down.")), "NWBRH7");
  assert.ok(isSigil(await sigil(enc.encode("x")))); assert.ok(!isSigil("ILOU00"));
});
test("HAVE, NONE and SILENT all come back", async () => {
  const { a, have, m } = await mesh();
  const s = await have.offer(enc.encode("hello mesh"));
  m.send([a.ring(s, 100)], 100, a);
  const [r] = await a.settle(5000);
  assert.deepEqual(Object.fromEntries(r.outcomes), { 201: "HAVE", 202: "NONE", 203: "SILENT" });
  assert.equal(new TextDecoder().decode(r.content), "hello mesh");
  assert.ok(m.log.every(f => f.length === 13));
});
test("a forged answer is caught", async () => {
  const { a, have, m } = await mesh();
  const s = await sigil(enc.encode("real")); have.store.set(s, enc.encode("fake"));
  m.send([a.ring(s, 100)], 100, a);
  assert.equal((await a.settle(5000))[0].outcomes.get(201), "BAD");
});
test("a full 1,518-byte fax-sized payload round-trips", async () => {
  const { a, have, m } = await mesh();
  const img = Uint8Array.from({ length: MAX_BYTES }, (_, i) => (i * 37) & 255);
  const s = await have.offer(img);
  m.send([a.ring(s, 100)], 100, a);
  assert.deepEqual((await a.settle(5000))[0].content, img);
});
