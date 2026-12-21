// Live delivery paths for the SoCal map: real Meshtastic traceroutes published by meshview
// (meshview.socalmesh.org), fetched by hark-lweb's topology-live workflow every 10 minutes and
// committed to the data branch topology-live-data (lweb.paths-live/1). Receive-only: the map
// only GETs a static JSON file from raw.githubusercontent.com (CORS-ok, no token, nothing about
// the user is sent). Grade: "reported" by meshview - other people's receivers, not heard by your
// radio and not an estimate.
import { decode, hex } from "../radio/path-record.js";

export const LIVE_URL = "https://raw.githubusercontent.com/abbotkinney/hark-lweb/topology-live-data/paths-live.json";
export const BUNDLED_URL = "./paths-live.json";
export const LIVE_SCHEMA = "lweb.paths-live/1";
export const LIVE_REFRESH_MS = 5 * 60 * 1000;
export const STALE_AFTER_MS = 30 * 60 * 1000;
export const LIVE_COLOR = "#ff6bd6";
export const LIVE_LABEL = "reported (meshview, live)";

const num = v => typeof v === "number" && Number.isFinite(v);
const str = (v, n = 80) => typeof v === "string" ? v.replace(/[\u0000-\u001f\u007f]/g, " ").trim().slice(0, n) : null;

/** Validate and sanitize a paths-live.json document. Throws on anything that is not the schema. */
export function parseLive(doc) {
  if (!doc || doc.schema !== LIVE_SCHEMA) throw Error("not " + LIVE_SCHEMA);
  if (!num(doc.checked_at) || !Array.isArray(doc.paths) || !Array.isArray(doc.edges) || typeof doc.nodes !== "object") throw Error("malformed live paths");
  const nodes = new Map();
  for (const [k, n] of Object.entries(doc.nodes || {})) {
    const id = Number(k); if (!Number.isInteger(id) || !n) continue;
    const ok = num(n.lat) && num(n.lon) && Math.abs(n.lat) <= 90 && Math.abs(n.lon) <= 180 && !(n.lat === 0 && n.lon === 0);
    nodes.set(id, {id, hex: str(n.hex, 12) || "!" + (id >>> 0).toString(16).padStart(8, "0"), name: str(n.name), short: str(n.short, 8), role: str(n.role, 24),
      lat: ok ? n.lat : null, lon: ok ? n.lon : null});
  }
  const hopOf = h => ({n: h.n | 0, id: Number.isInteger(h.id) ? h.id : null, known: !!h.known && Number.isInteger(h.id), hex: str(h.hex, 12), name: str(h.name) || "unknown relay", snr: num(h.snr) ? h.snr : null});
  const paths = doc.paths.filter(p => p && Array.isArray(p.hops) && p.hops.length >= 2 && num(p.time)).map(p => ({
    id: str(p.id, 64), packetId: p.packet_id, time: p.time, channel: str(p.channel, 24), dir: p.dir === "back" ? "back" : "towards",
    stage: p.stage === "reply" ? "reply" : "request", complete: !!p.complete, origin: p.origin ? hopOf(p.origin) : null, target: p.target ? hopOf(p.target) : null,
    hops: p.hops.map(hopOf), recordHex: /^[0-9a-f]{4,1024}$/.test(p.record_hex || "") ? p.record_hex : null, address: /^lweb:\/\/[0-9a-f]{8}\/p\/[A-Za-z0-9_-]+$/.test(p.address || "") ? p.address : null}))
    .sort((a, b) => b.time - a.time);
  const edges = doc.edges.filter(e => Number.isInteger(e.a) && Number.isInteger(e.b) && num(e.last_seen))
    .map(e => ({a: e.a, b: e.b, count: e.count | 0, lastSeen: e.last_seen, firstSeen: e.first_seen, snr: num(e.snr_last) ? e.snr_last : null, kinds: (e.kinds || []).map(k => str(k, 20))}));
  return {schema: LIVE_SCHEMA, checkedAt: doc.checked_at, newest: num(doc.newest_path_time) ? doc.newest_path_time : null, counts: doc.counts || {}, nodes, paths, edges, source: str(doc.source) || "meshview"};
}

/** Header badge: age of the last successful check by the workflow. */
export function liveAge(live, now = Date.now(), from = "remote") {
  if (!live) return {level: "none", text: "Live paths unavailable", short: "No live paths"};
  const ms = Math.max(0, now - live.checkedAt * 1000), min = Math.round(ms / 60000);
  const ago = min < 1 ? "just now" : min < 90 ? min + " min ago" : Math.round(min / 60) + " h ago";
  if (from === "bundled") return {level: "bundled", min, text: "Bundled snapshot of live paths · " + ago, short: "Bundled · " + ago};
  if (ms > STALE_AFTER_MS) return {level: "stale", min, text: "Live paths stale · checked " + ago, short: "Stale · " + ago};
  return {level: "live", min, text: "Live · " + ago, short: "Live · " + ago};
}

/** Lines that can be drawn: both ends have a published position. */
export function drawableEdges(live) {
  if (!live) return [];
  const out = [];
  for (const e of live.edges) { const a = live.nodes.get(e.a), b = live.nodes.get(e.b); if (a?.lat != null && b?.lat != null) out.push({...e, A: a, B: b}); }
  return out;
}

/** Hop rows for one path (name, !id, SNR dB, placed?) - what the Paths tab shows. */
export function hopRows(live, p) {
  return p.hops.map((h, k) => { const n = h.known ? live.nodes.get(h.id) : null;
    return {k, known: h.known, name: h.known ? (n?.name || h.name || h.hex) : "unknown relay (did not add itself)", hex: h.known ? h.hex || n?.hex : null,
      snr: k === 0 ? null : h.snr, snrText: k === 0 ? "origin" : h.snr == null ? "–" : (h.snr > 0 ? "+" : "") + h.snr.toFixed(2).replace(/0$/, "") + " dB",
      lat: n?.lat ?? null, lon: n?.lon ?? null}; });
}

/** Check a path's lweb.path-record/1 bytes against its hop list (same codec as radio/path-record.js). */
export function recordMatches(p) {
  if (!p.recordHex) return false;
  const r = decode(Uint8Array.from(p.recordHex.match(/../g).map(x => parseInt(x, 16))));
  const known = r.hops.filter(h => h.carrier === "meshtastic").map(h => [parseInt(hex(h.id), 16), h.snr]);
  const mine = p.hops.filter(h => h.known).map(h => [h.id, h.snr]);
  return JSON.stringify(known) === JSON.stringify(mine) && r.hops.filter(h => h.carrier === "gap").reduce((s, h) => s + h.id[0], 0) === p.hops.filter(h => !h.known).length;
}

export function pathTitle(p) {
  const o = p.hops[0], t = p.hops.at(-1);
  return `${o.name} → ${p.complete ? t.name : (p.target?.name ? p.target.name + " (in flight)" : t.name)}`;
}
