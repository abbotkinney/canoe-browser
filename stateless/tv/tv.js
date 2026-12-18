// RP-13 TV: live 80x60 1-bit video where every change is one canonical 13-byte FAX_DELTA.
// The picture on screen is what the reference StateEngine rebuilt from those frames.
//
// TV profile (rides on RP-13 v1, no codec change):
//   - A broadcaster announces HELLO with CAP_FAX (0x0004); uptime_s carries the stream epoch.
//   - A new epoch resets the receiver's framebuffer to the blank baseline, then the broadcaster
//     sends every non-blank row again, so anyone joining mid-stream locks on within one refresh.
//   - Between refreshes, only changed rows travel: FAX_DELTA(row_y, row XOR previous).
//   - FAX_DELTA has no sender field, so a link carries one broadcaster; deltas bind to the
//     most recent FAX HELLO heard on that link.
import { StateEngine, OP } from "../socal/vendor/rp13_state_engine.js";

export const W = 80, H = 60, ROW = 10, FB = ROW * H, CAP_FAX = 0x0004;

const f13 = (op, fill) => { const b = new Uint8Array(13); b[0] = op; fill(b, new DataView(b.buffer)); return b; };
export const hello = (id, epoch) => f13(OP.HELLO, (b, v) => { v.setUint16(1, id); v.setUint16(3, CAP_FAX); v.setUint32(9, epoch >>> 0); });
export const faxDelta = (row, mask) => f13(OP.FAX_DELTA, (b, v) => { v.setUint16(1, row); b.set(mask.subarray(0, 10), 3); });

const BAYER = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5];

// luma: Float32Array(W*H) in 0..255. Auto-levels, then ordered dither to a packed 1-bit frame.
export function dither(luma, { invert = false, contrast = 1.0 } = {}) {
  let lo = 255, hi = 0;
  for (const v of luma) { if (v < lo) lo = v; if (v > hi) hi = v; }
  const span = Math.max(hi - lo, 24), out = new Uint8Array(FB);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    let v = (luma[y * W + x] - lo) / span;                       // 0..1
    v = Math.min(1, Math.max(0, (v - 0.5) * contrast + 0.5));
    const on = v * 16 > BAYER[(y & 3) * 4 + (x & 3)] + 0.5;
    if (on !== invert) out[y * ROW + (x >> 3)] |= 0x80 >> (x & 7);
  }
  return out;
}

// Changed rows between what receivers hold and the target frame, worst first.
export function deltas(held, target, maxRows = H) {
  const rows = [];
  for (let y = 0; y < H; y++) {
    const mask = new Uint8Array(ROW); let bits = 0;
    for (let i = 0; i < ROW; i++) { const x = held[y * ROW + i] ^ target[y * ROW + i]; mask[i] = x; bits += popcount(x); }
    if (bits) rows.push({ y, mask, bits });
  }
  rows.sort((a, b) => b.bits - a.bits);
  return rows.slice(0, maxRows);
}
const popcount = x => { let c = 0; while (x) { c += x & 1; x >>= 1; } return c; };

export class Broadcaster {
  constructor(id = 0x7E57, { refreshMs = 10000 } = {}) {
    this.id = id; this.epoch = 1; this.held = new Uint8Array(FB); this.refreshMs = refreshMs; this.lastRefresh = -Infinity;
  }
  // Frames to send this tick. maxRows caps airtime: rows not sent now are sent on later ticks.
  tick(target, nowMs, maxRows = H) {
    const out = [];
    if (nowMs - this.lastRefresh >= this.refreshMs) {
      this.epoch++; this.lastRefresh = nowMs; this.held = new Uint8Array(FB);
      out.push(hello(this.id, this.epoch));
      maxRows = H;                                                  // a refresh always repaints fully
    }
    for (const r of deltas(this.held, target, maxRows)) {
      for (let i = 0; i < ROW; i++) this.held[r.y * ROW + i] ^= r.mask[i];
      out.push(faxDelta(r.y, r.mask));
    }
    return out;
  }
}

export class Receiver {
  constructor() { this.engine = new StateEngine(new Uint8Array(8)); this.peer = null; this.epoch = new Map(); this.counts = { APPLIED: 0, dropped: 0 }; }
  hear(frame, nowMs) {
    if (frame[0] === OP.HELLO) {
      const v = new DataView(frame.buffer, frame.byteOffset, 13), id = v.getUint16(1), caps = v.getUint16(3), ep = v.getUint32(9);
      const r = this.engine.apply(frame, nowMs);
      if (r.reason === "APPLIED" && caps & CAP_FAX) {
        if (this.epoch.get(id) !== ep) { this.engine.installFaxBaseline(id, new Uint8Array(FB)); this.epoch.set(id, ep); }
        this.peer = id;
      }
      return r;
    }
    const r = this.engine.apply(frame, nowMs, this.peer);
    r.reason === "APPLIED" ? this.counts.APPLIED++ : this.counts.dropped++;
    return r;
  }
  get framebuffer() { return this.peer === null ? null : this.engine.fax.get(this.peer) || null; }
}

// LoRa time on air (Semtech AN1200.13), milliseconds.
export function airtimeMs(bytes, sf = 7, bwHz = 250000, cr = 5, preamble = 16) {
  const ts = (1 << sf) / bwHz * 1000, de = ts > 16 ? 1 : 0;
  const n = 8 + Math.max(Math.ceil((8 * bytes - 4 * sf + 28 + 16) / (4 * (sf - 2 * de))) * cr, 0);
  return (preamble + 4.25) * ts + n * ts;
}
