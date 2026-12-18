// Bell: ring the mesh for a sigil and always learn something. JS port of bluebox/bell.py.
// Frames are canonical RP-13 v1 and pass through the vendored reference StateEngine.
import { StateEngine, OP } from "../socal/vendor/rp13_state_engine.js";

export const TPL_BELL = 0xB1, TPL_REPLY = 0xB2, BELL_PAGE = 1, ASK = 1, CHUNK = 6, MAX_CHUNKS = 253;
export const MAX_BYTES = CHUNK * MAX_CHUNKS;
const B32 = "0123456789ABCDEFGHJKMNPQRSTVWXYZ";
const enc = new TextEncoder(), dec = new TextDecoder();

export async function sigil(bytes) {
  const d = new Uint8Array(await crypto.subtle.digest("SHA-256", bytes));
  const h = ((d[0] << 24 >>> 0) + (d[1] << 16) + (d[2] << 8) + d[3]) >>> 2;
  let s = ""; for (let i = 5; i >= 0; i--) s += B32[(h >>> (5 * i)) & 31]; return s;
}
export const isSigil = s => typeof s === "string" && s.length === 6 && [...s].every(c => B32.includes(c));

const f13 = (op, fill) => { const b = new Uint8Array(13); b[0] = op; fill(b, new DataView(b.buffer)); return b; };
const ascii = (b, at, s, n) => { const x = enc.encode(s).slice(0, n); b.set(x, at); };
export const hello = id => f13(OP.HELLO, (b, v) => { v.setUint16(1, id); v.setUint16(3, 0x0008); });
export const webOpen = (page, tpl, node, flags, slug) => f13(OP.WEB_OPEN, (b, v) => { b[1] = page; b[2] = tpl; v.setUint16(3, node); b[6] = flags; ascii(b, 7, slug, 6); });
export const patchEx = (node, page, slot, text) => f13(OP.WEB_PATCH_EX, (b, v) => { v.setUint16(1, node); b[3] = page; b[4] = slot; ascii(b, 5, text, 8); });
export const action = (page, btn, sender, arg) => f13(OP.WEB_ACTION, (b, v) => { b[1] = page; b[2] = btn; v.setUint16(3, sender); b.set(arg.slice(0, 8), 5); });
export const replyPage = nonce => 2 + nonce % 253;
const b64u = u8 => btoa(String.fromCharCode(...u8)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
const unb64u = s => Uint8Array.from(atob(s.replace(/-/g, "+").replace(/_/g, "/") + "=".repeat((4 - s.length % 4) % 4)), c => c.charCodeAt(0));

function engine() {
  const anchors = new Uint8Array(8);
  const e = new StateEngine(anchors);
  e.registerTemplate(TPL_BELL, [1], [ASK]);
  e.registerTemplate(TPL_REPLY, Array.from({length: 254}, (_, i) => i + 1));
  return e;
}

export class Responder {
  constructor(nodeId, { mute = false, name = "" } = {}) {
    this.nodeId = nodeId; this.mute = mute; this.name = name; this.store = new Map(); this.inbox = engine();
  }
  beacon() { return [hello(this.nodeId), webOpen(BELL_PAGE, TPL_BELL, this.nodeId, 0, "BELL")]; }
  async offer(bytes) {
    if (bytes.length > MAX_BYTES) throw Error("too big for one sigil");
    const s = await sigil(bytes); this.store.set(s, bytes); return s;
  }
  hear(frame, now) {
    if (frame.length !== 13 || (frame[0] & 63) !== OP.WEB_ACTION) return [];
    this.inbox.apply(this.beacon()[1], now);           // only its own bell page lives here
    const r = this.inbox.apply(frame, now);
    if (r.reason !== "APPLIED" || r.value.action_id !== ASK || r.value.sender_id === this.nodeId || this.mute) return [];
    const args = r.value.args, s = dec.decode(args.slice(0, 6)), nonce = (args[6] << 8) | args[7];
    if (!isSigil(s)) return [];
    const page = replyPage(nonce), data = this.store.get(s);
    if (!data) return [webOpen(page, TPL_REPLY, this.nodeId, 0, s), patchEx(this.nodeId, page, 1, "NONE")];
    const out = [webOpen(page, TPL_REPLY, this.nodeId, 1, s), patchEx(this.nodeId, page, 1, "HAVE" + data.length)];
    for (let k = 0; k * CHUNK < data.length; k++) out.push(patchEx(this.nodeId, page, 2 + k, b64u(data.slice(k * CHUNK, (k + 1) * CHUNK))));
    return out;
  }
}

export class Asker {
  constructor(nodeId) { this.nodeId = nodeId; this.engine = engine(); this.known = new Map(); this.rings = new Map(); this.drops = 0; }
  ring(s, now, waitMs = 3000) {
    if (!isSigil(s)) throw Error("not a sigil");
    const nonce = crypto.getRandomValues(new Uint16Array(1))[0];
    this.rings.set(nonce, { sigil: s, nonce, askedAt: now, deadline: now + waitMs,
      heard: new Set([...this.known.keys()].filter(n => n !== this.nodeId)), outcomes: new Map(), content: null });
    const arg = new Uint8Array(8); arg.set(enc.encode(s)); arg[6] = nonce >> 8; arg[7] = nonce & 255;
    return action(BELL_PAGE, ASK, this.nodeId, arg);
  }
  hear(frame, now) {
    const r = this.engine.apply(frame, now);
    if (r.reason !== "APPLIED") { this.drops++; return []; }
    if (r.opcode === OP.WEB_OPEN && r.page_id === BELL_PAGE) this.known.set(r.node_id, now);
    return [];
  }
  async settle(now, force = false) {
    const done = [];
    for (const [nonce, ring] of this.rings) {
      const page = replyPage(nonce);
      for (const [, e] of this.engine.pages) {
        if (e.page_id !== page || e.template_id !== TPL_REPLY || ring.outcomes.has(e.node_id)) continue;
        if (e.expires_at_ms < ring.askedAt + this.engine.pageLeaseMs) continue;
        const st = e.slots.get(1);
        if (st === "NONE") ring.outcomes.set(e.node_id, "NONE");
        else if (typeof st === "string" && st.startsWith("HAVE")) {
          const n = Number(st.slice(4)), need = Math.ceil(n / CHUNK);
          if (Array.from({length: need}, (_, k) => e.slots.has(2 + k)).every(Boolean)) {
            const raw = new Uint8Array(n); let o = 0;
            for (let k = 0; k < need; k++) { const c = unb64u(e.slots.get(2 + k)); raw.set(c.slice(0, n - o), o); o += c.length; }
            if (await sigil(raw) === ring.sigil) { ring.outcomes.set(e.node_id, "HAVE"); ring.content ??= raw; }
            else ring.outcomes.set(e.node_id, "BAD");
          }
        }
      }
      if (force || now >= ring.deadline) {
        for (const n of ring.heard) if (!ring.outcomes.has(n)) ring.outcomes.set(n, "SILENT");
        this.rings.delete(nonce); done.push(ring);
      }
    }
    return done;
  }
}
