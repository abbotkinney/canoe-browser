/* Canoe topology v2 UX helpers: clustering, "near you" resource list, offline place/ZIP search,
 * saved view (view only), hour-rounded last-seen. Pure module: no DOM, no network, no storage.
 * The page and the node tests both use it.
 *
 * Privacy: nothing here sends, logs or stores a position. The page keeps the geolocation fix in
 * memory only; the saved view is the map's centre/width rounded to ~1 km, written only when the
 * user pans, zooms or picks a place (never from the fix itself). */

import { GRADES, GRADE_ORDER } from "./topology-v2.js";

export const TYPES = Object.freeze({
  meshcore:   {label: "MeshCore",          short: "MC",   shape: "diamond"},
  meshtastic: {label: "Meshtastic",        short: "MT",   shape: "circle"},
  aprs:       {label: "APRS",              short: "APRS", shape: "triangle"},
  nwr:        {label: "NOAA Weather Radio", short: "NWR", shape: "square"}
});
export const TYPE_ORDER = ["meshcore", "meshtastic", "aprs", "nwr"];

/** Where the map opens when nothing was saved: a readable LA metro view (Santa Monica to Downtown to Long Beach). */
export const DEFAULT_VIEW = Object.freeze({lat: 33.94, lon: -118.30, km: 60});
export const VIEW_KEY = "canoe.topology.view.v1";
export const LIMITS = Object.freeze({minKm: 0.8, maxKm: 900});
/** Zoom thresholds by visible map width (km). */
export const ZOOM = Object.freeze({clusterOffKm: 4, edgesAllKm: 8, edgesPlausibleKm: 25, selectCapKm: 6, locateKm: 8});

const R_KM = 6371.0088;
export function distanceKm(a, b) {
  const t = Math.PI / 180, dLat = (b.lat - a.lat) * t, dLon = (b.lon - a.lon) * t;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * t) * Math.cos(b.lat * t) * Math.sin(dLon / 2) ** 2;
  return 2 * R_KM * Math.asin(Math.min(1, Math.sqrt(h)));
}

export function fmtDistance(km) {
  if (km == null || !Number.isFinite(km)) return "";
  const mi = km / 1.609344;
  return (mi < 10 ? mi.toFixed(1) : Math.round(mi)) + " mi";
}

/** Last seen, rounded to the hour (personal devices are hour-rounded in the snapshot anyway). */
export function hourAgo(seenSec, nowMs = Date.now()) {
  if (!seenSec) return "unknown";
  const h = Math.round(Math.max(0, nowMs - seenSec * 1000) / 3600e3);
  if (h < 1) return "within the hour";
  if (h < 48) return "~" + h + " h ago";
  return "~" + Math.round(h / 24) + " days ago";
}

/** Grade-sorted edge summary for each node: best (strongest, non-stale preferred) grade and link count. */
export function linkIndex(graph) {
  const idx = new Map();
  for (const e of graph.edges) for (const id of [e.a, e.b]) {
    let r = idx.get(id); if (!r) idx.set(id, r = {count: 0, best: null, bestStale: null, byGrade: {}});
    r.count++; r.byGrade[e.state.grade] = (r.byGrade[e.state.grade] || 0) + 1;
    const rank = GRADES[e.state.grade].rank;
    if (!e.state.stale) { if (r.best == null || rank < GRADES[r.best].rank) r.best = e.state.grade; }
    else if (r.bestStale == null || rank < GRADES[r.bestStale].rank) r.bestStale = e.state.grade;
  }
  return idx;
}
export function bestLink(idx, id) {
  const r = idx.get(id);
  if (!r) return {grade: null, text: "no links", count: 0};
  if (r.best) return {grade: r.best, text: r.best, count: r.count};
  return {grade: r.bestStale, text: r.bestStale + " (faded)", count: r.count};
}

/** Greedy screen-space clustering. points: [{id, net, x, y, w}] (CSS px). Heavier points (infrastructure)
 * seed clusters first so a router, not a phone, anchors a bubble. Returns clusters with counts by type. */
export function cluster(points, radiusPx = 34) {
  const order = [...points].sort((p, q) => (q.w || 0) - (p.w || 0) || (p.id < q.id ? -1 : 1));
  const cell = radiusPx, grid = new Map(), out = [];
  const key = (x, y) => Math.floor(x / cell) + "," + Math.floor(y / cell);
  for (const p of order) {
    let best = null, bd = radiusPx;
    const cx = Math.floor(p.x / cell), cy = Math.floor(p.y / cell);
    for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) for (const c of grid.get((cx + i) + "," + (cy + j)) || []) {
      const d = Math.hypot(c.x0 - p.x, c.y0 - p.y); if (d < bd) { bd = d; best = c; }
    }
    if (!best) {
      best = {x0: p.x, y0: p.y, sx: 0, sy: 0, ids: [], byNet: {}, infra: 0};
      const k = key(p.x, p.y); (grid.get(k) || grid.set(k, []).get(k)).push(best); out.push(best);
    }
    best.ids.push(p.id); best.sx += p.x; best.sy += p.y; best.byNet[p.net] = (best.byNet[p.net] || 0) + 1; if (p.w) best.infra++;
  }
  return out.map(c => ({x: c.sx / c.ids.length, y: c.sy / c.ids.length, ids: c.ids, count: c.ids.length, byNet: c.byNet, infra: c.infra}));
}

export function clusterTotals(clusters) {
  const byNet = {}; let total = 0;
  for (const c of clusters) { total += c.count; for (const [k, v] of Object.entries(c.byNet)) byNet[k] = (byNet[k] || 0) + v; }
  return {total, byNet};
}

/** Infrastructure resources sorted by distance from ref ({lat, lon}). Personal devices are never listed. */
export function nearResources(graph, ref, {nets = null, limit = 30, idx = null, bounds = null, nowMs = Date.now()} = {}) {
  const li = idx || linkIndex(graph), rows = [];
  for (const n of graph.nodes.values()) {
    if (!n.infra || (nets && !nets.has(n.net))) continue;
    if (bounds && !(n.lat >= bounds.s && n.lat <= bounds.n && n.lon >= bounds.w && n.lon <= bounds.e)) continue;
    const km = distanceKm(ref, n), b = bestLink(li, n.id);
    rows.push({id: n.id, net: n.net, type: TYPES[n.net]?.label || n.net, name: n.name || n.id, kind: n.kind, radio: n.radio,
      km, dist: fmtDistance(km), grade: b.grade, gradeText: b.text, links: b.count, seen: hourAgo(n.seen, nowMs), lat: n.lat, lon: n.lon});
  }
  rows.sort((a, b) => a.km - b.km || (a.id < b.id ? -1 : 1));
  return limit ? rows.slice(0, limit) : rows;
}

/** The nearest station of each "always-on" type (NOAA weather radio, APRS fixed station). */
export function pinnedResources(graph, ref, opts = {}) {
  const all = nearResources(graph, ref, {...opts, limit: 0, bounds: null});
  return ["nwr", "aprs"].map(net => all.find(r => r.net === net)).filter(Boolean);
}

/** Offline search over the bundled list. Digits search ZIP codes; text searches places, neighbourhoods and aliases. */
export function searchPlaces(index, query, limit = 8) {
  const q = String(query || "").trim().toLowerCase().replace(/\s+/g, " ");
  if (!q || !index) return [];
  if (/^\d{1,5}$/.test(q)) {
    return (index.zips || []).filter(z => z[0].startsWith(q)).slice(0, limit)
      .map(z => ({name: z[0], label: z[0] + " · " + z[3], lat: z[1], lon: z[2], kind: "zip"}));
  }
  const alias = Object.entries(index.aliases || {}).find(([a]) => a.toLowerCase() === q);
  const target = alias ? alias[1].toLowerCase() : null;
  const scored = [];
  for (const p of index.places || []) {
    const n = p[0].toLowerCase();
    let s = n === q || n === target ? 0 : n.startsWith(q) ? 1 : n.split(/[\s-]/).some(w => w.startsWith(q)) ? 2 : n.includes(q) ? 3 : -1;
    if (s < 0) continue;
    scored.push([s, p[3], p]);
  }
  scored.sort((a, b) => a[0] - b[0] || a[1] - b[1] || (a[2][0] < b[2][0] ? -1 : 1));
  return scored.slice(0, limit).map(([, , p]) => ({name: p[0], label: p[0] + (p[4] === "neighbourhood" ? " · Los Angeles" : ""), lat: p[1], lon: p[2], kind: p[4]}));
}

/** Map labels for the current width: tiered, so the whole-region view shows only a few cities. */
export function labelsFor(index, widthKm) {
  const maxTier = widthKm > 160 ? 1 : widthKm > 60 ? 2 : widthKm > 18 ? 3 : 4;
  return (index?.places || []).filter(p => p[3] <= maxTier && !(p[5] && widthKm <= p[5]));
}

/** Saved view: centre rounded to 0.01 deg (~1 km) and width. Never contains a geolocation fix. */
export function encodeView(v) {
  return JSON.stringify({lat: Math.round(v.lat * 100) / 100, lon: Math.round(v.lon * 100) / 100, km: Math.round(v.km * 10) / 10});
}
export function decodeView(s) {
  try {
    const v = JSON.parse(s);
    if (![v.lat, v.lon, v.km].every(Number.isFinite)) return null;
    if (v.lat < 30 || v.lat > 38 || v.lon < -124 || v.lon > -112) return null;
    return {lat: v.lat, lon: v.lon, km: Math.max(LIMITS.minKm, Math.min(LIMITS.maxKm, v.km))};
  } catch { return null; }
}

/** Width to fly to when the user taps a node: closer, but capped so a tap never jumps all the way in. */
export function selectZoomKm(currentKm, capKm = ZOOM.selectCapKm) {
  return currentKm <= capKm ? currentKm : Math.max(capKm, currentKm / 2);
}

/** Edge grades worth drawing at this width (strong evidence first; hypotheses only when zoomed in). */
export function gradesAt(widthKm) {
  if (widthKm <= ZOOM.edgesAllKm) return new Set(GRADE_ORDER);
  if (widthKm <= ZOOM.edgesPlausibleKm) return new Set(["observed", "reported", "overlay", "plausible"]);
  return new Set(["observed", "reported", "overlay"]);
}
