// Chirp chat: short messages as canonical RP-13 frames, built for the audio modem.
// message = HELLO(node) + WEB_OPEN(page, TPL_CHAT, node, flags = slot count, "CHAT")
//           + WEB_PATCH_EX(node, page, k, <= 8 UTF-8 bytes) for k = 1..n
// Each slot is its own independently valid value; the page shows slots in order.
import { StateEngine, OP } from "../socal/vendor/rp13_state_engine.js";

export const TPL_CHAT = 0xC1, MAX_SLOTS = 32, CAP_WEB = 0x0008;
const enc = new TextEncoder(), dec = new TextDecoder();
const f13 = (op, fill) => { const b = new Uint8Array(13); b[0] = op; fill(b, new DataView(b.buffer)); return b; };

export function chunks(text) {
  const out = []; let cur = [];
  for (const ch of text) { const b = [...enc.encode(ch)];
    if (cur.length + b.length > 8) { out.push(Uint8Array.from(cur)); cur = []; }
    cur.push(...b); }
  if (cur.length) out.push(Uint8Array.from(cur));
  return out.slice(0, MAX_SLOTS);
}

export function encodeMessage(node, page, text) {
  const parts = chunks(text);
  const frames = [
    f13(OP.HELLO, (b, v) => { v.setUint16(1, node); v.setUint16(3, CAP_WEB); }),
    f13(OP.WEB_OPEN, (b, v) => { b[1] = page; b[2] = TPL_CHAT; v.setUint16(3, node); b[6] = parts.length; b.set(enc.encode("CHAT"), 7); }),
  ];
  parts.forEach((p, i) => frames.push(f13(OP.WEB_PATCH_EX, (b, v) => { v.setUint16(1, node); b[3] = page; b[4] = i + 1; b.set(p, 5); })));
  return frames;
}

export class Inbox {
  constructor(me) {
    this.me = me; this.engine = new StateEngine(new Uint8Array(8));
    this.engine.registerTemplate(TPL_CHAT, Array.from({ length: MAX_SLOTS }, (_, i) => i + 1));
    this.want = new Map();                        // node:page -> slot count
  }
  // Returns {result, self, message?} where message = {node, page, text, done}.
  hear(frame, nowMs) {
    const v = new DataView(frame.buffer, frame.byteOffset, 13), op = frame[0];
    const node = op === OP.HELLO || op === OP.WEB_PATCH_EX ? v.getUint16(1) : op === OP.WEB_OPEN ? v.getUint16(3) : null;
    if (node === this.me) return { result: "SELF", self: true };
    const r = this.engine.apply(frame, nowMs);
    const out = { result: r.reason, node };
    if (r.reason !== "APPLIED") return out;
    if (op === OP.WEB_OPEN && frame[2] === TPL_CHAT) this.want.set(node + ":" + frame[1], frame[6]);
    if (op === OP.WEB_OPEN || op === OP.WEB_PATCH_EX) {
      const page = op === OP.WEB_OPEN ? frame[1] : frame[3], key = node + ":" + page;
      const entry = this.engine.pages.get(key), n = this.want.get(key) || 0;
      if (entry) {
        let text = "", have = 0;
        for (let k = 1; k <= n; k++) { const s = entry.slots.get(k); if (s !== undefined) { text += s; have++; } else text += "·"; }
        out.message = { node, page, text, done: n > 0 && have === n };
      }
    }
    return out;
  }
}
