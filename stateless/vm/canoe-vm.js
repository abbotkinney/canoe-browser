// Canoe VM: the HHVM / Harmony Q6 VM (vendored from hark-lweb, see VM.md) on a virtual
// serial port, bridged to band frames. No x86 Linux guest runs here (VM.md says why).
//
// Pure helpers (tested under node) + a small controller used by vm/index.html.
// Rules kept here, not in the UI:
//  * every connector is off on load; nothing about a connection goes into the page link
//  * band router: exactly ws://127.0.0.1:8915/ (Track B node, LWB1 frames, no tokens in URLs)
//  * USB radio (WebSerial) and Bluetooth are listen-only: this file never writes to them
//  * ham:* bands carry plain text only and only through the router, which appends the
//    operator callsign (none is set by default, so the router refuses); never invent one
//  * LLM bridge: only a user-typed http://localhost or 127.0.0.1 URL, off by default; the
//    answer is shown as text and never executed

export const ROUTER_URL = "ws://127.0.0.1:8915/";
export const CHANNEL = "harmony-band-frames";   // same BroadcastChannel as the hark-lweb VM and mobile pages

// Mirrors node/lweb_bandframe.py DEFAULT_BANDS + PROFILES on hark-lweb vm-track-b-nixos.
export const BANDS = [
  { band: "915MHz", rules: "fcc-part15", label: "915 MHz ISM (US)" },
  { band: "868MHz", rules: "etsi-srd", label: "868 MHz SRD (EU)" },
  { band: "433MHz", rules: "etsi-srd", label: "433 MHz" },
  { band: "2.4GHz", rules: "fcc-part15", label: "2.4 GHz ISM · LoRa SX1280 / ExpressLRS" },
  { band: "meshcore:us", rules: "fcc-part15", label: "MeshCore US · 910.525 MHz BW62.5 SF7 CR4/5" },
  { band: "meshcore:eu", rules: "etsi-srd", label: "MeshCore EU/UK narrow · 869.618 MHz BW62.5 SF8 CR4/8" },
  { band: "ham:2m", rules: "fcc-part97", label: "2 m · APRS 144.390 MHz" },
  { band: "ham:70cm", rules: "fcc-part97", label: "70 cm · 420-450 MHz" },
  { band: "ham:33cm", rules: "fcc-part97", label: "33 cm · 902-928 MHz" },
  { band: "ham:aredn5.8", rules: "fcc-part97", label: "AREDN 5 cm · 5650-5925 MHz" },
  { band: "ham:aredn3.4", rules: "fcc-part97-secondary", label: "AREDN 9 cm · 3300-3445 MHz (US: secondary, pending FCC)" },
  { band: "ham:aredn2.4", rules: "fcc-part97", label: "AREDN 13 cm · 2390-2450 MHz" },
  { band: "ham:40m", rules: "fcc-part97", label: "40 m HF · JS8Call 7.078 MHz (General+)" },
  { band: "ham:20m", rules: "fcc-part97", label: "20 m HF · JS8Call 14.078 MHz (General+)" },
];
export const BAND_RE = /^[A-Za-z0-9.:_-]{1,16}$/;
export const isHam = b => typeof b === "string" && b.startsWith("ham:");
export const knownBand = b => BANDS.some(x => x.band === b);

// ---------------------------------------------------------------- SLIP (RFC 1055) and KISS
const END = 0xC0, ESC = 0xDB, ESC_END = 0xDC, ESC_ESC = 0xDD;
export function slipEncode(payload) {
  const out = [END];
  for (const b of payload) { if (b === END) out.push(ESC, ESC_END); else if (b === ESC) out.push(ESC, ESC_ESC); else out.push(b); }
  out.push(END); return Uint8Array.from(out);
}
export class SlipDecoder {
  constructor(max = 255) { this.buf = []; this.esc = false; this.bad = false; this.max = max; this.dropped = 0; }
  push(bytes) {
    const out = [];
    for (let b of bytes) {
      if (b === END) { if (this.buf.length && !this.bad) out.push(Uint8Array.from(this.buf)); else if (this.bad) this.dropped++; this.buf = []; this.esc = this.bad = false; continue; }
      if (this.bad) continue;
      if (this.esc) { this.esc = false; if (b === ESC_END) b = END; else if (b === ESC_ESC) b = ESC; else { this.bad = true; continue; } }
      else if (b === ESC) { this.esc = true; continue; }
      this.buf.push(b); if (this.buf.length > this.max) this.bad = true;
    }
    return out;
  }
}
// KISS (RNode / TNC) is SLIP framing plus a command byte; command 0x00 (port 0) is a data frame.
export class KissDecoder {
  constructor() { this.slip = new SlipDecoder(600); }
  push(bytes) { return this.slip.push(bytes).filter(f => f.length > 1 && (f[0] & 0x0F) === 0x00).map(f => f.subarray(1)); }
}

// ---------------------------------------------------------------- kernel command line
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export function validUuid(s) { return typeof s === "string" && UUID_RE.test(s) && !/^0{8}-0{4}-0{4}-0{4}-0{12}$/.test(s); }
export function newUuid(rand = n => crypto.getRandomValues(new Uint8Array(n))) {
  const b = rand(16); b[6] = (b[6] & 0x0f) | 0x40; b[8] = (b[8] & 0x3f) | 0x80;
  const h = [...b].map(x => x.toString(16).padStart(2, "0")).join("");
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
}
// What the doc's "Linux Kernel Cmdline" field means here: the same key=value words a guest
// would read from /proc/cmdline, applied to the Canoe VM before it boots.
export function parseCmdline(text) {
  const r = { params: {}, flags: [], errors: [], vm_uuid: null, bands: [], console: "ttyS0" };
  const s = String(text ?? "");
  if (s.length > 512) { r.errors.push("cmdline longer than 512 characters"); return r; }
  for (const tok of s.trim().split(/\s+/).filter(Boolean)) {
    const i = tok.indexOf("=");
    if (i < 0) { if (/^[A-Za-z0-9._-]{1,32}$/.test(tok)) r.flags.push(tok); else r.errors.push(`bad word ${tok}`); continue; }
    const k = tok.slice(0, i), v = tok.slice(i + 1);
    if (!/^[A-Za-z0-9._-]{1,32}$/.test(k)) { r.errors.push(`bad key ${k}`); continue; }
    r.params[k] = v;
    if (k === "vm_uuid" || k === "lweb.vm_uuid") { if (validUuid(v)) r.vm_uuid = v.toLowerCase(); else r.errors.push("vm_uuid is not a UUID"); }
    else if (k === "bands" || k === "radio_bands") {
      for (const b of v.split(",").filter(Boolean)) { if (knownBand(b)) r.bands.push(b); else r.errors.push(`unknown band ${b}`); }
      if (r.bands.length > 4) { r.errors.push("at most 4 bands"); r.bands = r.bands.slice(0, 4); }
    } else if (k === "console") { if (/^ttyS[0-3]$/.test(v)) r.console = v; else r.errors.push("console must be ttyS0-3"); }
  }
  return r;
}

// ---------------------------------------------------------------- URL guards
export function checkRouterUrl(u) {
  if (u !== ROUTER_URL) throw Error("the band router connector only talks to " + ROUTER_URL);
  return u;
}
// LLM bridge: a local model server the user runs (Ollama default port 11434). Loopback only.
export function checkLlmUrl(u) {
  let url; try { url = new URL(String(u).trim()); } catch { throw Error("not a URL"); }
  if (url.protocol !== "http:" && url.protocol !== "https:") throw Error("use http:// or https://");
  if (!["localhost", "127.0.0.1", "[::1]"].includes(url.hostname)) throw Error("only localhost / 127.0.0.1 (a model on this device)");
  if (url.username || url.password) throw Error("no user:pass in the URL");
  if (url.search || url.hash || /[?#]/.test(u)) throw Error("no ?query or #fragment (no tokens in URLs)");
  if (url.pathname !== "/") throw Error("give the server root, e.g. http://127.0.0.1:11434");
  return url.origin;
}
export async function askLlm(origin, model, prompt, fetchFn = fetch) {
  const o = checkLlmUrl(origin);
  if (!/^[A-Za-z0-9._:/-]{1,64}$/.test(model)) throw Error("bad model name");
  const r = await fetchFn(o + "/api/generate", { method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ model, prompt: String(prompt).slice(0, 4000), stream: false }), credentials: "omit", referrerPolicy: "no-referrer" });
  if (!r.ok) throw Error("LLM server answered " + r.status);
  const j = await r.json();
  return String(j.response ?? j.message?.content ?? "").slice(0, 8000);   // text only, never executed
}

// ---------------------------------------------------------------- the VM on ttyS0
const hex = u => [...u].map(b => b.toString(16).padStart(2, "0")).join("");
export class CanoeVM {
  constructor(S, { log = () => {}, serial = () => {} } = {}) {
    this.S = S; this.log = log; this.serial = serial; this.boot("console=ttyS0");
  }
  boot(cmdline) {
    this.cmd = parseCmdline(cmdline);
    this.arena = this.S.arenaInit(); this.state = this.S.newState(); this.rx = []; this.tx = 0;
    this.log(`boot: cmdline "${String(cmdline).trim()}"${this.cmd.errors.length ? " · ignored: " + this.cmd.errors.join("; ") : ""}`);
    return this.cmd;
  }
  // One 13-byte RP-13 frame in on ttyS0 (from a connector or the user). Returns the result code.
  input(frame, via = "local") {
    const { rc, out } = this.S.stepRp13(this.arena, this.state, frame);
    this.state = out; this.rx.push({ via, rc, n: frame.length });
    this.log(`ttyS0 ← ${via} ${frame.length}B ${hex(frame).slice(0, 26)} → ${this.S.HB_NAMES[rc]} tick=${out.tick} gas=${out.gas} acc=0x${out.acc.toString(16)}`);
    return rc;
  }
  // VM output on ttyS0: SLIP-framed bytes, handed to the connectors.
  output(frame) { this.tx++; this.serial(slipEncode(frame), frame); }
  hash() { return this.S.hashState(this.state).toString(16).padStart(16, "0"); }
  snapshot() { return this.S.packState(this.state); }
}

export const helloFrame = nid => Uint8Array.from([0x01, nid >> 8 & 255, nid & 255, 0, 8, 0, 0, 0, 0, 0, 0, 0, 0]);
// 0x22 WEB_ACTION: run up to 6 sled ops on acc (forward), e.g. [1, 2, 3, 4]
export function actionFrame(ops, reverse = false) {
  const f = new Uint8Array(13); f[0] = 0x22; f[5] = reverse ? 1 : 0; f[6] = Math.min(ops.length, 6);
  ops.slice(0, 6).forEach((o, i) => { f[7 + i] = o & 0x3F; }); return f;
}
