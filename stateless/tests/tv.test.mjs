import test from "node:test";
import assert from "node:assert/strict";
import { W, H, FB, dither, deltas, Broadcaster, Receiver, hello, faxDelta, airtimeMs } from "../tv/tv.js";

const scene = t => { const l = new Float32Array(W * H);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) l[y * W + x] = 128 + 127 * Math.sin((x + t * 3) / 6) * Math.cos((y - t) / 5);
  return l; };
const same = (a, b) => a && b && a.length === b.length && a.every((v, i) => v === b[i]);

test("frames are canonical 13-byte RP-13", () => {
  assert.equal(hello(1, 2).length, 13); assert.equal(hello(1, 2)[0], 0x01);
  assert.equal(faxDelta(59, new Uint8Array(10)).length, 13); assert.equal(faxDelta(5, new Uint8Array(10))[0], 0x12);
});

test("receiver rebuilds the exact picture through the reference engine", () => {
  const tx = new Broadcaster(), rx = new Receiver();
  for (let t = 0; t < 40; t++) { const img = dither(scene(t)); for (const f of tx.tick(img, t * 100)) rx.hear(f, t * 100);
    assert.ok(same(rx.framebuffer, img), "frame " + t); }
  assert.equal(rx.counts.dropped, 0);
});

test("static picture costs nothing after the first paint", () => {
  const tx = new Broadcaster(1, { refreshMs: 1e9 }), img = dither(scene(0));
  assert.ok(tx.tick(img, 0).length > 1); assert.equal(tx.tick(img, 100).length, 0);
});

test("row cap trades latency for airtime and still converges", () => {
  const tx = new Broadcaster(1, { refreshMs: 1e9 }), rx = new Receiver(), img = dither(scene(3));
  for (const f of tx.tick(new Uint8Array(FB), 0)) rx.hear(f, 0);
  let n = 0; while (!same(rx.framebuffer, img) && n < 20) { const fs = tx.tick(img, ++n * 100, 8); assert.ok(fs.length <= 8); for (const f of fs) rx.hear(f, n * 100); }
  assert.ok(same(rx.framebuffer, img));
});

test("a viewer who joins mid-stream locks on at the next refresh", () => {
  const tx = new Broadcaster(9, { refreshMs: 1000 }), late = new Receiver(); let img;
  for (let t = 0; t < 30; t++) { img = dither(scene(t)); const fs = tx.tick(img, t * 100); if (t >= 7) for (const f of fs) late.hear(f, t * 100); }
  assert.ok(same(late.framebuffer, img));
});

test("deltas pick the most-changed rows first", () => {
  const a = new Uint8Array(FB), b = new Uint8Array(FB); b[10] = 0x01; b.fill(0xFF, 300, 310);
  const d = deltas(a, b); assert.equal(d[0].y, 30); assert.equal(d[1].y, 1);
});

test("airtime estimate is in the right range", () => {
  const ms = airtimeMs(26, 7, 250000); assert.ok(ms > 20 && ms < 40, String(ms));
});
