import test from "node:test";
import assert from "node:assert/strict";
import { modulate, Demodulator } from "../chirp/modem.js";
import { Responder, Asker } from "../bell/bell.js";
import { encodeSpace, decodeSpace, address, parseAddress, blocks, Library, soundSeconds } from "../spaces/space.js";

const mem = () => { const m = new Map(); return { getItem: k => m.get(k) ?? null, setItem: (k, v) => m.set(k, String(v)) }; };
function overSound(frames, rate = 44100) {
  const gap = new Float32Array(Math.round(rate * 0.06)), parts = [new Float32Array(777)];
  for (const f of frames) parts.push(modulate(f, rate, 0.6), gap);
  parts.push(new Float32Array(rate / 4));
  const n = parts.reduce((a, p) => a + p.length, 0), s = new Float32Array(n); let o = 0;
  for (const p of parts) { s.set(p, o); o += p.length; }
  let seed = 3; for (let i = 0; i < n; i++) s[i] = 0.5 * s[i] + ((seed = (seed * 16807) % 2147483647) / 2147483647 - 0.5) * 0.15;
  const d = new Demodulator(rate), out = []; for (let i = 0; i < n; i += 4096) out.push(...d.push(s.subarray(i, i + 4096)));
  return out;
}

test("a space round-trips and its address is its content", async () => {
  const b = encodeSpace("Venice Mesh", "# Hi\nNext meetup at the skate park.\n- bring a node\nSee lweb:MF1RX5");
  assert.deepEqual(decodeSpace(b), { title: "Venice Mesh", body: "# Hi\nNext meetup at the skate park.\n- bring a node\nSee lweb:MF1RX5" });
  const a = await address(b); assert.match(a, /^lweb:[0-9A-HJKMNP-TV-Z]{6}$/);
  assert.equal(await address(encodeSpace("Venice Mesh", "changed")) === a, false);
  assert.equal(parseAddress("web+lweb:mf1rx5"), "MF1RX5"); assert.equal(parseAddress("lweb://MF1RX5"), "MF1RX5"); assert.equal(parseAddress("lweb:MF1RXU"), null);
  const bl = blocks("# Hi\n- a lweb:MF1RX5 b"); assert.equal(bl[0].kind, "h"); assert.deepEqual(bl[1].parts, [{ text: "a " }, { link: "MF1RX5" }, { text: " b" }]);
  assert.throws(() => encodeSpace("", "x")); assert.throws(() => encodeSpace("t", "x".repeat(2000)));
});

test("phone B opens phone A's space by its address, over sound", async () => {
  const lib = new Library(mem());
  const bytes = encodeSpace("Venice Mesh", "Meetup Saturday 10am, boardwalk at Windward.");
  const sg = await lib.put(bytes, true);
  const A = new Responder(101); await A.offer(lib.get(sg));
  const B = new Asker(202);
  const ring = B.ring(sg, 0, 60_000);
  const heardByA = overSound([ring]);
  assert.equal(heardByA.length, 1);
  const answer = heardByA.flatMap(f => A.hear(f, 10));
  assert.equal(answer.length, 2 + Math.ceil(bytes.length / 6));
  for (const f of overSound(answer)) B.hear(f, 20);
  const [done] = await B.settle(30, true);
  assert.equal(done.outcomes.get(101), "HAVE");
  assert.deepEqual(decodeSpace(done.content), decodeSpace(bytes));
  const libB = new Library(mem()); assert.equal(await libB.put(done.content), sg);   // B now carries it too
  assert.ok(soundSeconds(bytes.length) < 20);
});

test("a tampered copy is refused", async () => {
  const bytes = encodeSpace("Real", "the real one");
  const A = new Responder(1); const sg = await A.offer(bytes);
  A.store.set(sg, encodeSpace("Fake", "not it"));                   // a liar under the same address
  const B = new Asker(2), ring = B.ring(sg, 0, 1000);
  for (const f of A.hear(ring, 1)) B.hear(f, 2);
  const [done] = await B.settle(3, true);
  assert.equal(done.outcomes.get(1), "BAD"); assert.equal(done.content, null);
});
