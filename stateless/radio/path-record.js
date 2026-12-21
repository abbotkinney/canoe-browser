// L-Web delivery-path record v1 (lweb.path-record/1). Spec: stateless/PATH-RECORD.md.
// A compact, ordered list of the hops a packet took, carried with every L-Web codex batch
// Canoe sends or relays (codex item profile 0x50 "path/1", always the LAST item so older
// decoders keep every frame before it). Pure module: no DOM, no network, no clock reads
// except where a caller passes `now`.
//
// Wire layout (all integers big-endian unless noted):
//   b0      version<<4 | flags        version = 1; flags bit0 TRUNCATED, bit1 T0
//   b1      hop count n (0..255)
//   [b]     dropped hop count          only if TRUNCATED
//   [u32]   t0, unix seconds           only if T0
//   n hops: hop byte = carrier<<5 | (idLen-1)<<3 | HAS_T<<2 | HAS_SNR<<1 | HAS_RSSI
//           id (idLen = 1..4 bytes, as the carrier exposes it)
//           [t]    LEB128 varint, 10 ms units since t0 (receive time at this hop)
//           [snr]  int8, quarter-dB (SNR * 4)
//           [rssi] int8, dBm

export const VERSION = 1;
export const FLAG = Object.freeze({ TRUNCATED: 1, T0: 2 });
export const CARRIER = Object.freeze({ unknown: 0, meshcore: 1, meshtastic: 2, sound: 3, hub: 4, canoe: 5, gap: 7 });
export const CARRIER_NAME = Object.freeze(Object.fromEntries(Object.entries(CARRIER).map(([k, v]) => [v, k])));
export const T_UNIT_MS = 10;
// Carrier MTUs for one L-Web codex batch (radio-side payload limits).
export const MTU = Object.freeze({ meshcore: 165, meshtastic: 233 });
export const RP13_ITEM = 14;            // codex profile byte + 13-byte RP-13 frame
export const PATH_ITEM_HEADER = 3;      // codex profile byte + u16 length
export const CODEX_HEADER = 1;          // codex version byte
// Codex item profile for the record. Not yet in hark-lweb's codex.json: proposed there as 0x50 ("P").
export const PATH_PROFILE = Object.freeze({ byte: 0x50, id: "path/1", kind: "variable", max_length: 255, route: "path",
  schema: "lweb.path-record/1", note: "Delivery-path record (stateless/PATH-RECORD.md). Always the last item in a batch." });

export class PathRecordError extends Error { constructor(code) { super(code); this.code = code; } }
const fail = code => { throw new PathRecordError(code); };

const toId = id => {
  const b = id instanceof Uint8Array ? id : typeof id === "number" ? u32(id) : Uint8Array.from(id || []);
  if (b.length < 1 || b.length > 4) fail("ERR_ID_LENGTH");
  return b;
};
export const u32 = n => Uint8Array.from([(n >>> 24) & 255, (n >>> 16) & 255, (n >>> 8) & 255, n & 255]);
export const hex = b => Array.from(b, x => x.toString(16).padStart(2, "0")).join("");
export const fromHex = h => Uint8Array.from((h.match(/../g) || []).map(x => parseInt(x, 16)));
const i8 = v => { const r = Math.round(v); return r < -128 ? -128 : r > 127 ? 127 : r; };

function varint(n, out) { if (!Number.isInteger(n) || n < 0) fail("ERR_TIME"); while (n > 127) { out.push((n & 127) | 128); n = Math.floor(n / 128); } out.push(n); }

/** Normalize one hop. carrier: name or number; id: bytes (1..4), or a uint32 (4 bytes);
 *  tMs: ms since t0 (null when the carrier gives no time); snr dB; rssi dBm. */
export function hop({ carrier = "unknown", id, tMs = null, snr = null, rssi = null }) {
  const c = typeof carrier === "number" ? carrier : CARRIER[carrier];
  if (c === undefined || c < 0 || c > 7) fail("ERR_CARRIER");
  return { carrier: CARRIER_NAME[c] ?? "reserved" + c, c, id: toId(id), tMs: tMs == null ? null : Math.max(0, Math.round(tMs / T_UNIT_MS) * T_UNIT_MS),
    snr: snr == null ? null : i8(snr * 4) / 4, rssi: rssi == null ? null : i8(rssi) };
}
/** A gap hop stands for `count` relays the carrier did not expose (e.g. Meshtastic hop_start-hop_limit). */
export const gapHop = count => hop({ carrier: "gap", id: Uint8Array.from([Math.max(1, Math.min(255, count))]) });

export function makeRecord({ t0 = null, hops = [], dropped = 0 } = {}) {
  return { t0: t0 == null ? null : (t0 >>> 0), dropped: Math.min(255, dropped | 0), hops: hops.map(h => (h.c !== undefined ? h : hop(h))) };
}

export function hopSize(h) {
  let n = 1 + h.id.length;
  if (h.tMs != null) { let v = Math.round(h.tMs / T_UNIT_MS); do { n++; v = Math.floor(v / 128); } while (v > 0); }
  if (h.snr != null) n++; if (h.rssi != null) n++;
  return n;
}
export const headerSize = r => 2 + (r.dropped ? 1 : 0) + (r.t0 != null ? 4 : 0);
export const recordSize = r => headerSize(r) + r.hops.reduce((s, h) => s + hopSize(h), 0);

export function encode(rec) {
  const r = rec.hops && rec.hops.every(h => h.c !== undefined) ? rec : makeRecord(rec);
  if (r.hops.length > 255) fail("ERR_HOPS");
  const out = [(VERSION << 4) | (r.dropped ? FLAG.TRUNCATED : 0) | (r.t0 != null ? FLAG.T0 : 0), r.hops.length];
  if (r.dropped) out.push(r.dropped);
  if (r.t0 != null) out.push(...u32(r.t0));
  for (const h of r.hops) {
    out.push((h.c << 5) | ((h.id.length - 1) << 3) | (h.tMs != null ? 4 : 0) | (h.snr != null ? 2 : 0) | (h.rssi != null ? 1 : 0), ...h.id);
    if (h.tMs != null) varint(Math.round(h.tMs / T_UNIT_MS), out);
    if (h.snr != null) out.push(i8(h.snr * 4) & 255);
    if (h.rssi != null) out.push(i8(h.rssi) & 255);
  }
  return Uint8Array.from(out);
}

export function decode(bytes) {
  const b = bytes instanceof Uint8Array ? bytes : Uint8Array.from(bytes);
  if (b.length < 2) fail("ERR_TRUNCATED");
  if (b[0] >> 4 !== VERSION) fail("ERR_VERSION");
  if (b[0] & 0x0c) fail("ERR_FLAGS");
  let i = 2; const n = b[1], r = { t0: null, dropped: 0, hops: [] };
  const need = k => { if (i + k > b.length) fail("ERR_TRUNCATED"); };
  if (b[0] & FLAG.TRUNCATED) { need(1); r.dropped = b[i++]; }
  if (b[0] & FLAG.T0) { need(4); r.t0 = ((b[i] << 24) | (b[i + 1] << 16) | (b[i + 2] << 8) | b[i + 3]) >>> 0; i += 4; }
  for (let k = 0; k < n; k++) {
    need(1); const hb = b[i++], c = hb >> 5, idLen = ((hb >> 3) & 3) + 1;
    need(idLen); const id = b.slice(i, i + idLen); i += idLen;
    let tMs = null, snr = null, rssi = null;
    if (hb & 4) { let v = 0, m = 1, x, guard = 0; do { need(1); x = b[i++]; v += (x & 127) * m; m *= 128; if (++guard > 5) fail("ERR_TIME"); } while (x & 128); tMs = v * T_UNIT_MS; }
    if (hb & 2) { need(1); snr = ((b[i++] << 24) >> 24) / 4; }
    if (hb & 1) { need(1); rssi = (b[i++] << 24) >> 24; }
    r.hops.push({ carrier: CARRIER_NAME[c] ?? "reserved" + c, c, id, tMs, snr, rssi });
  }
  if (i !== b.length) fail("ERR_TRAILING");
  return r;
}

/** Budget for the record inside one batch that still carries `frames` RP-13 frames. */
export const budgetFor = (carrier, frames = 1) => (MTU[carrier] ?? carrier) - CODEX_HEADER - PATH_ITEM_HEADER - frames * RP13_ITEM;

/** Append a hop (relays append themselves). When the record would exceed `budget`, the oldest
 *  hops after the origin are dropped (origin kept, newest kept) and counted in `dropped`. */
export function appendHop(rec, h, { budget = budgetFor("meshcore") } = {}) {
  const r = { t0: rec.t0, dropped: rec.dropped, hops: [...rec.hops, h.c !== undefined ? h : hop(h)] };
  while (recordSize(r) > budget) {
    if (r.hops.length <= 2) fail("ERR_BUDGET");
    r.hops.splice(1, 1); r.dropped = Math.min(255, r.dropped + 1);
  }
  return r;
}

/** How many hops of a given shape fit in a budget (header with t0 and a truncation byte assumed). */
export function hopsThatFit(budget, sample, { t0 = true, truncated = true } = {}) {
  const head = 2 + (t0 ? 4 : 0) + (truncated ? 1 : 0), per = hopSize(sample.c !== undefined ? sample : hop(sample));
  return Math.max(0, Math.floor((budget - head) / per));
}

/* ---------- codex integration ---------- */
export const withPathProfile = table => table.profiles.some(p => p.byte === PATH_PROFILE.byte) ? table :
  { ...table, profiles: [...table.profiles.filter(p => p.kind !== "reserved"), PATH_PROFILE, ...table.profiles.filter(p => p.kind === "reserved")] };

/** Pack as many RP-13 frames as fit next to the record into one carrier batch.
 *  Returns {batch, sent, rest}. The record is always the last item. */
export function packBatch(codex, frames, rec, carrier) {
  const mtu = MTU[carrier] ?? carrier, rb = encode(rec);
  const room = mtu - CODEX_HEADER - PATH_ITEM_HEADER - rb.length;
  const k = Math.min(frames.length, Math.floor(room / RP13_ITEM));
  if (k < 1 && frames.length) fail("ERR_BUDGET");
  const batch = codex.encode([...frames.slice(0, k).map(f => ["rp13-v1", f]), ["path/1", rb]]);
  if (batch.length > mtu) fail("ERR_BUDGET");
  return { batch, sent: k, rest: frames.slice(k) };
}
/** Split a batch into RP-13 frames and the path record (null when the sender attached none). */
export function unpackBatch(codex, batch) {
  const d = codex.decode(batch), frames = [], out = { frames, record: null, error: d.error };
  for (const it of d.items) {
    if (it.profile === "rp13-v1") frames.push(it.payload);
    else if (it.profile === "path/1") { try { out.record = decode(it.payload); } catch (e) { out.recordError = e.code || String(e); } }
  }
  return out;
}

/** Human rows for a path view. */
export function describe(rec) {
  return rec.hops.map((h, i) => ({ n: i, carrier: h.carrier, id: h.carrier === "gap" ? `${h.id[0]} unseen hop${h.id[0] === 1 ? "" : "s"}` : hex(h.id),
    t: h.tMs == null ? null : (h.tMs / 1000).toFixed(2) + " s", snr: h.snr, rssi: h.rssi }));
}
export const toB64url = b => { let s = ""; for (const x of b) s += String.fromCharCode(x); return btoa(s).replace(/=+$/, "").replace(/\+/g, "-").replace(/\//g, "_"); };
export const fromB64url = s => { if (!/^[A-Za-z0-9_-]{3,400}$/.test(s)) fail("ERR_SYNTAX"); const bin = atob(s.replace(/-/g, "+").replace(/_/g, "/")); return Uint8Array.from(bin, c => c.charCodeAt(0)); };
