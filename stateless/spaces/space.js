// L-Web Spaces: small pages addressed by what they contain.
// A space is UTF-8 text: "LWS1\n" + title + "\n" + body. Its address is lweb:<sigil>,
// the Bell sigil (SHA-256, 30 bits, Crockford-style base32). Anyone may carry a copy;
// a copy is only shown when it hashes back to its address. The sigil is a locator, not a
// security hash: 30 bits can be forged by brute force, so spaces are public and unsigned.
import { sigil, isSigil, MAX_BYTES } from "../bell/bell.js";

export const MAGIC = "LWS1", SOUND_BUDGET = 480;      // bytes that cross by sound in about 20 s
const enc = new TextEncoder(), dec = new TextDecoder("utf-8", { fatal: true });

export function encodeSpace(title, body) {
  title = String(title).replace(/[\r\n]+/g, " ").trim().slice(0, 60);
  body = String(body).replace(/\r\n?/g, "\n").trim();
  if (!title) throw Error("a space needs a title");
  const bytes = enc.encode(`${MAGIC}\n${title}\n${body}`);
  if (bytes.length > MAX_BYTES) throw Error(`too big: ${bytes.length} of ${MAX_BYTES} bytes`);
  return bytes;
}

export function decodeSpace(bytes) {
  const text = dec.decode(bytes), i = text.indexOf("\n"), j = text.indexOf("\n", i + 1);
  if (text.slice(0, i) !== MAGIC) throw Error("not a space");
  return { title: j < 0 ? text.slice(i + 1) : text.slice(i + 1, j), body: j < 0 ? "" : text.slice(j + 1) };
}

export const address = async bytes => "lweb:" + await sigil(bytes);
export function parseAddress(s) {
  const m = String(s || "").trim().toUpperCase().replace(/^WEB\+LWEB:/, "").replace(/^LWEB:\/*/, "");
  return isSigil(m) ? m : null;
}

// Airtime estimate for the Bell answer (open + HAVE + one frame per 6 bytes) over sound.
export const soundSeconds = n => +((2 + Math.ceil(n / 6)) * (25 * 8 / 1200 + 0.06)).toFixed(1);

// Body markup, deliberately tiny: "# " heading, "- " item, lweb:XXXXXX links. Returns
// plain data; the page builds DOM nodes with textContent, never innerHTML.
export function blocks(body) {
  return body.split("\n").map(line => {
    const kind = line.startsWith("# ") ? "h" : line.startsWith("- ") ? "li" : line.trim() ? "p" : "gap";
    const text = kind === "h" || kind === "li" ? line.slice(2) : line;
    const parts = []; let last = 0;
    for (const m of text.matchAll(/lweb:([0-9A-HJKMNP-TV-Z]{6})\b/gi)) {
      if (m.index > last) parts.push({ text: text.slice(last, m.index) });
      parts.push({ link: m[1].toUpperCase() }); last = m.index + m[0].length;
    }
    if (last < text.length) parts.push({ text: text.slice(last) });
    return { kind, parts };
  });
}

// Library: every space this Canoe made or opened. Opening a space means carrying it.
export class Library {
  constructor(storage = globalThis.localStorage) { this.s = storage; }
  _all() { try { return JSON.parse(this.s.getItem("lweb.spaces") || "{}"); } catch { return {}; } }
  _save(all) { this.s.setItem("lweb.spaces", JSON.stringify(all)); }
  async put(bytes, mine = false) {
    const sg = await sigil(bytes), all = this._all();
    all[sg] = { b: btoa(String.fromCharCode(...bytes)), mine: mine || all[sg]?.mine || false, at: Date.now() };
    this._save(all); return sg;
  }
  get(sg) { const e = this._all()[sg]; return e ? Uint8Array.from(atob(e.b), c => c.charCodeAt(0)) : null; }
  list() { return Object.entries(this._all()).map(([sigil, e]) => ({ sigil, mine: e.mine, at: e.at })).sort((a, b) => b.at - a.at); }
  remove(sg) { const all = this._all(); delete all[sg]; this._save(all); }
}
