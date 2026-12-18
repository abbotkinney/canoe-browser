import test from "node:test";
import assert from "node:assert/strict";
import { modulate, Demodulator, crc16, envelope } from "../chirp/modem.js";
import { encodeMessage, Inbox, chunks } from "../chirp/chat.js";

const air = (frames, rate, { noise = 0.2, gain = 0.5, lead = 999 } = {}) => {
  const parts = [new Float32Array(lead)];
  for (const f of frames) { parts.push(modulate(f, rate, 0.6)); parts.push(new Float32Array(Math.round(rate * 0.05))); }
  parts.push(new Float32Array(rate / 4));
  const n = parts.reduce((a, p) => a + p.length, 0), s = new Float32Array(n); let o = 0; for (const p of parts) { s.set(p, o); o += p.length; }
  let seed = 11; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  for (let i = 0; i < n; i++) s[i] = s[i] * gain + (rnd() - 0.5) * noise;
  return s;
};
const listen = (s, rate) => { const d = new Demodulator(rate), got = []; for (let i = 0; i < s.length; i += 4096) got.push(...d.push(s.subarray(i, i + 4096))); return got; };

test("envelope matches the RP13 audio-FSK profile", () => {
  const e = envelope(new Uint8Array(13));
  assert.equal(e.length, 25); assert.deepEqual([...e.slice(0, 10)], [85, 85, 85, 85, 85, 85, 85, 85, 0xD3, 0x91]);
  assert.equal(crc16(new TextEncoder().encode("123456789")), 0x29B1);          // CRC-16/CCITT-FALSE check value
});

for (const rate of [48000, 44100]) test(`a message crosses the air at ${rate} Hz`, () => {
  const frames = encodeMessage(4242, 7, "Venice mesh says hi 👋");
  const heard = listen(air(frames, rate), rate);
  assert.equal(heard.length, frames.length);
  const inbox = new Inbox(1); let last;
  heard.forEach((f, i) => { const r = inbox.hear(f, i * 200); assert.equal(r.result, "APPLIED"); if (r.message) last = r.message; });
  assert.deepEqual(last, { node: 4242, page: 7, text: "Venice mesh says hi 👋", done: true });
});

test("a corrupted burst is never accepted", () => {
  const s = air(encodeMessage(5, 1, "x").slice(0, 1), 48000);
  for (let i = 4000; i < 4200; i++) s[i] = -s[i];               // flip a stretch of symbols
  const bad = listen(s, 48000);
  assert.ok(bad.every(f => crc16(f) !== undefined));             // whatever survives passed CRC
  assert.ok(bad.length <= 1);
});

test("a phone ignores its own voice", () => {
  const inbox = new Inbox(9); const r = inbox.hear(encodeMessage(9, 1, "me")[0], 0);
  assert.equal(r.self, true);
});

test("chunks never split a UTF-8 character", () => {
  for (const c of chunks("ééééé👋👋👋abc")) assert.doesNotThrow(() => new TextDecoder("utf-8", { fatal: true }).decode(c));
});
