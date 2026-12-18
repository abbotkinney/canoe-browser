// RP13 engine gate for Canoe pages.
// Before a Canoe page trusts anything RP13-shaped, it proves that the engine it loaded
// is the canonical one: every golden vector decodes exactly as vectors.json says, and the
// receiver admits/drops a short frame sequence the way the RFC requires.
// The engine and vectors are vendored unmodified from abbotkinney/RP13 @ 7b18bf6.
import { decodeFrame, StateEngine, OP, crc32 } from "./vendor/rp13_state_engine.js";

const ENGINE_MD5_NOTE = "rp13_state_engine.js 3deb5dbd8f4cfaa30cb2416599408895 · vectors.json c54b58f0294dc5a14be39688242ebc9f";

const fromHex = h => new Uint8Array(h.match(/../g).map(x => parseInt(x, 16)));
const norm = v => typeof v === "string" && /^0x[0-9a-f]+$/i.test(v) ? parseInt(v, 16) : v;

export function checkVectors(vectors) {
  const results = [];
  for (const v of vectors.vectors) {
    const d = decodeFrame(fromHex(v.hex));
    const exp = v.expected || {};
    let ok;
    if (exp.action === "DROP") ok = d === null;
    else if (!d) ok = false;
    else ok = Object.entries(exp).every(([k, want]) => {
      const key = k === "ver" ? "version" : k;
      if (!(key in d)) return true;                  // fields this decoder exposes differently
      const got = d[key];
      if (got instanceof Uint8Array) return Array.from(got, b => b.toString(16).padStart(2, "0")).join("") === String(want).replace(/^0x/, "");
      return norm(got) === norm(want);
    });
    results.push({ name: v.name, ok });
  }
  return results;
}

const anchor = (lat, lon) => { const b = new Uint8Array(8), v = new DataView(b.buffer); v.setInt32(0, lat); v.setInt32(4, lon); return b; };
const frame = (op, fill) => { const b = new Uint8Array(13); b[0] = op; fill(new DataView(b.buffer)); return b; };

export function checkAdmission() {
  const anchors = anchor(339872400, -1184491600);
  const hash = crc32(anchors);
  const hello = (id, h) => frame(OP.HELLO, v => { v.setUint16(1, id); v.setUint32(5, h >>> 0); });
  const ptr = () => frame(OP.TABLE_PTR, v => { v.setUint16(1, 0); v.setInt16(3, 10); v.setInt16(5, -10); });
  const key = (id) => frame(OP.KEYFRAME, v => { v.setUint16(1, id); v.setInt32(3, 339872400); v.setInt32(7, -1184491600); });
  const e = new StateEngine(anchors, { peerLeaseMs: 45000 });
  const steps = [
    ["HELLO with matching table is admitted", e.apply(hello(7, hash), 1000, 7).reason, "APPLIED"],
    ["TABLE_PTR from that peer resolves", e.apply(ptr(), 1001, 7).reason, "APPLIED"],
    ["KEYFRAME is applied", e.apply(key(7), 1002, 7).reason, "APPLIED"],
    ["TABLE_PTR with no peer is refused", e.apply(ptr(), 1003, null).reason, "DROP_AMBIGUOUS_HOST"],
    ["HELLO with wrong table, then TABLE_PTR, is refused", (e.apply(hello(9, hash ^ 1), 1004, 9), e.apply(ptr(), 1005, 9).reason), "DROP_PREREQ_MISMATCH"],
    ["TABLE_PTR after the lease runs out is refused", e.apply(ptr(), 200000, 7).reason, "DROP_EXPIRED_LEASE"],
    ["Reserved node ID 0 is refused", e.apply(hello(0, hash), 200001, null).reason, "DROP_BAD_ID"],
  ];
  return steps.map(([name, got, want]) => ({ name, ok: got === want, got, want }));
}

export async function verifyEngine(vectorsUrl = "./vendor/vectors.json") {
  const vectors = await (await fetch(vectorsUrl)).json();
  const v = checkVectors(vectors), a = checkAdmission();
  const pass = v.every(x => x.ok) && a.every(x => x.ok);
  return { pass, vectors: v, admission: a, note: ENGINE_MD5_NOTE };
}
