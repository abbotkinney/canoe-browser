// RP-13 audio modem: the canonical audio-FSK profile from RP13/audio_fsk_transport.py.
// 1,200 symbols/s, mark 1,200 Hz = bit 1, space 2,200 Hz = bit 0, MSB first.
// Envelope: 8 x 0x55, sync 0xD391, one 13-byte RP-13 frame, CRC-16/CCITT-FALSE (big-endian).
// This modem adds acoustic clock search so it works at any sample rate (44.1 or 48 kHz),
// at any start offset, through a real speaker and microphone.
export const BAUD = 1200, MARK = 1200, SPACE = 2200, FRAME = 13;
const PREAMBLE = new Array(8).fill(0x55), SYNC = [0xD3, 0x91];

export function crc16(bytes) {
  let crc = 0xFFFF;
  for (const b of bytes) { crc ^= b << 8; for (let i = 0; i < 8; i++) crc = crc & 0x8000 ? ((crc << 1) ^ 0x1021) & 0xFFFF : (crc << 1) & 0xFFFF; }
  return crc;
}
export function envelope(frame) {
  if (frame.length !== FRAME) throw Error("one 13-byte RP-13 frame per burst");
  const c = crc16(frame); return Uint8Array.from([...PREAMBLE, ...SYNC, ...frame, c >> 8, c & 0xFF]);
}
const bitsOf = bytes => { const out = []; for (const b of bytes) for (let s = 7; s >= 0; s--) out.push((b >> s) & 1); return out; };

// Float32 samples for one burst, phase-continuous, with short fades to avoid clicks.
export function modulate(frame, rate = 48000, amp = 0.6) {
  const bits = bitsOf(envelope(frame)), spb = rate / BAUD, n = Math.ceil(bits.length * spb), out = new Float32Array(n);
  let ph = 0;
  for (let i = 0; i < n; i++) {
    const f = bits[Math.min(bits.length - 1, Math.floor(i / spb))] ? MARK : SPACE;
    ph += 2 * Math.PI * f / rate; if (ph > 2 * Math.PI) ph -= 2 * Math.PI;
    const fade = Math.min(1, i / (rate * 0.004), (n - i) / (rate * 0.004));
    out[i] = amp * fade * Math.sin(ph);
  }
  return out;
}

// Streaming demodulator. push() Float32 chunks; returns any frames whose CRC checks.
export class Demodulator {
  constructor(rate) {
    this.rate = rate; this.spb = rate / BAUD; this.win = Math.round(this.spb);
    this.need = Math.ceil((8 + 2 + FRAME + 2) * 8 * this.spb);
    this.d = []; this.base = 0;                      // discriminator samples; absolute index of d[0]
    this.n = 0; this.ring = []; this.acc = [0, 0, 0, 0];
    this.level = 0; this.last = -1e9;
  }
  _disc(x) {
    // Mix down at both tones; a one-symbol moving average is the low-pass.
    const t = this.n++, r = this.rate;
    const v = [x * Math.cos(2 * Math.PI * MARK * t / r), x * Math.sin(2 * Math.PI * MARK * t / r),
               x * Math.cos(2 * Math.PI * SPACE * t / r), x * Math.sin(2 * Math.PI * SPACE * t / r)];
    this.ring.push(v); for (let k = 0; k < 4; k++) this.acc[k] += v[k];
    if (this.ring.length > this.win) { const o = this.ring.shift(); for (let k = 0; k < 4; k++) this.acc[k] -= o[k]; }
    const m = this.acc[0] ** 2 + this.acc[1] ** 2, s = this.acc[2] ** 2 + this.acc[3] ** 2;
    this.level = 0.999 * this.level + 0.001 * (m + s);
    return (m - s) / (m + s + 1e-12);                 // +1 mark .. -1 space
  }
  push(chunk) {
    for (const x of chunk) this.d.push(this._disc(x));
    const found = [];
    const keep = this.need + 2 * Math.ceil(this.spb) * 20;
    if (this.d.length < this.need + this.win) return found;
    const step = Math.max(1, Math.floor(this.spb / 8)), syncBits = bitsOf([0x55, 0x55, ...SYNC]);
    // Try each sub-symbol phase; slice bits at symbol centres; look for preamble tail + sync.
    let best = null;
    for (let p = 0; p < this.spb && !best; p += step) {
      const bits = [];
      for (let c = p + this.win - 1 - this.spb / 2 + this.spb; c < this.d.length; c += this.spb) bits.push(this.d[Math.round(c)] > 0 ? 1 : 0);
      for (let i = 0; i + syncBits.length + (FRAME + 2) * 8 <= bits.length; i++) {
        let ok = true; for (let k = 0; k < syncBits.length; k++) if (bits[i + k] !== syncBits[k]) { ok = false; break; }
        if (!ok) continue;
        const body = new Uint8Array(FRAME + 2), at = i + syncBits.length;
        for (let b = 0; b < (FRAME + 2) * 8; b++) body[b >> 3] = (body[b >> 3] << 1) | bits[at + b];
        const frame = body.slice(0, FRAME), crc = (body[13] << 8) | body[14];
        if (crc16(frame) === crc) {
          const end = Math.round(p + this.win - 1 - this.spb / 2 + this.spb * (at + (FRAME + 2) * 8 + 1));
          best = { frame, end }; break;
        }
      }
    }
    if (best) { found.push(best.frame); this.d.splice(0, Math.min(this.d.length, best.end)); this.base += best.end; }
    else if (this.d.length > keep) { const drop = this.d.length - keep; this.d.splice(0, drop); this.base += drop; }
    return found;
  }
}
