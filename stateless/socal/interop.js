/* Canoe topology v3 interop: lweb:// addresses for map nodes, Spaces and path records, and
 * GeoJSON export/import of nodes + observed/estimated edges + path records.
 * Pure module (no DOM, no network). The map page, lweb-canoe.js and the tests share it.
 *
 * Map table: the map is an L-Web table whose hash is the first 4 bytes of
 * SHA-256("lweb.map.socal/1"), so its addresses use the ordinary lweb://<table-hash>/... form
 * that Canoe's Go bar already parses:
 *   lweb://<T>                      the map
 *   lweb://<T>/n/<prefix>/<key>     a node (snapshot id "<prefix>:<key>", e.g. mc:46f3e549c8e88f63)
 *   lweb://<T>/s/<slug>             an L-Web Space from the map's Spaces list
 *   lweb://<T>/p/<base64url>        a delivery-path record (stateless/PATH-RECORD.md)
 *   @socal  (alias of lweb://<T>)   and #lweb=<T>/... hash routes, like every other L-Web table. */
import { sha256Bytes } from "../sha256.js";
import { decode as decodeRecord, encode as encodeRecord, fromB64url, toB64url, fromHex, hex, gapHop } from "../radio/path-record.js";

export const MAP_SCHEMA = "lweb.map.socal/1";
export const MAP_TABLE = hex(sha256Bytes(new TextEncoder().encode(MAP_SCHEMA)).slice(0, 4));
export const MAP_ALIAS = "socal";
export const GEOJSON_SCHEMA = "lweb.map.geojson/1";
export const RECORDS_SCHEMA = "lweb.path-records/1";
const ID_RE = /^([a-z]{1,4}):([A-Za-z0-9-]{1,40})$/;

export const slug = s => String(s).toLowerCase().normalize("NFKD").replace(/[^\w\s-]/g, "").trim().replace(/[\s_]+/g, "-").replace(/-+/g, "-").slice(0, 40) || "space";
export const mapAddress = () => `lweb://${MAP_TABLE}`;
export function nodeAddress(id) { const m = ID_RE.exec(String(id)); if (!m) throw Error("ERR_NODE_ID"); return `lweb://${MAP_TABLE}/n/${m[1]}/${m[2]}`; }
export const spaceAddress = space => `lweb://${MAP_TABLE}/s/${slug(space.slug || space.name)}`;
export const pathAddress = recordBytes => `lweb://${MAP_TABLE}/p/${toB64url(recordBytes)}`;

/** Parse a map address. Returns null when the input is not for the map table (so the caller
 *  falls through to the cartridge resolver), or {kind: map|node|space|path, ...}. Throws ERR_SYNTAX
 *  for a malformed map address. */
export function parseMapAddress(input) {
  let v = String(input || "").trim();
  if (v.startsWith("#lweb=")) v = "lweb://" + v.slice(6);
  if (v === "@" + MAP_ALIAS || v.startsWith("@" + MAP_ALIAS + "/")) v = `lweb://${MAP_TABLE}` + v.slice(MAP_ALIAS.length + 1);
  const m = /^lweb:\/\/([0-9a-f]{8})(\/.*)?$/i.exec(v);
  if (!m || m[1].toLowerCase() !== MAP_TABLE) return null;
  const rest = (m[2] || "").replace(/\/$/, "");
  if (!rest) return { kind: "map", address: mapAddress() };
  let x;
  if ((x = /^\/n\/([a-z]{1,4})\/([A-Za-z0-9-]{1,40})$/.exec(rest))) return { kind: "node", id: x[1] + ":" + x[2], address: `lweb://${MAP_TABLE}${rest}` };
  if ((x = /^\/s\/([a-z0-9-]{1,40})$/.exec(rest))) return { kind: "space", slug: x[1], address: `lweb://${MAP_TABLE}${rest}` };
  if ((x = /^\/p\/([A-Za-z0-9_-]{3,400})$/.exec(rest))) { const bytes = fromB64url(x[1]); decodeRecord(bytes); return { kind: "path", bytes, b64: x[1], address: `lweb://${MAP_TABLE}${rest}` }; }
  throw Object.assign(Error("ERR_SYNTAX"), { code: "ERR_SYNTAX" });
}
/** Fragment the map page understands for a parsed address. */
export function mapFragment(r) {
  if (!r || r.kind === "map") return "";
  if (r.kind === "node") return "#node=" + encodeURIComponent(r.id);
  if (r.kind === "space") return "#space=" + r.slug;
  if (r.kind === "path") return "#path=" + r.b64;
  return "";
}
export function parseMapFragment(hash) {
  const h = String(hash || "").replace(/^#/, ""), [k, ...v] = h.split("="), val = decodeURIComponent(v.join("="));
  if (k === "node" && ID_RE.test(val)) return { kind: "node", id: val };
  if (k === "space" && /^[a-z0-9-]{1,40}$/.test(val)) return { kind: "space", slug: val };
  if (k === "path") { try { const bytes = fromB64url(val); decodeRecord(bytes); return { kind: "path", bytes }; } catch { return null; } }
  if (k === "lweb") { try { return parseMapAddress("#lweb=" + val); } catch { return null; } }
  return null;
}

/* ---------- privacy ---------- */
const FINDMY = /find.?my|airtag|offline.?finding|\bof[_-]?key|beacon|adv(ertis\w*)?[_-]?key|bt[_-]?(mac|addr)|ble[_-]?(mac|addr)|\bmac\b|irk/i;
export const round1km = v => Math.round(v * 100) / 100;                      // 0.01 deg ~ 1.1 km lat, ~0.9 km lon at 34N
function scrub(obj) { const o = {}; for (const [k, v] of Object.entries(obj || {})) if (!FINDMY.test(k) && v !== undefined) o[k] = v; return o; }
/** Path records leave only as the carrier exposed them, minus identifiers of unlisted devices:
 *  a multi-byte id that does not resolve to a listed infrastructure node becomes a 1-hop gap. */
export function redactRecord(rec, resolved) {
  return { t0: rec.t0, dropped: rec.dropped, hops: rec.hops.map((h, k) => {
    if (h.carrier === "gap" || h.id.length < 2 || resolved?.[k]?.id) return h;
    if (h.carrier === "canoe" || h.carrier === "sound" || h.carrier === "hub") return h;   // session-random Canoe ids
    return gapHop(1);
  }) };
}

/* ---------- GeoJSON export ---------- */
/** graph: buildGraph() result (with observed edges merged); packets: ObservedGraph.packets. */
export function toGeoJSON({ graph, packets = [], spaces = [], now = Date.now() }) {
  const features = [];
  for (const n of graph.nodes.values()) {
    const infra = !!n.infra, lat = infra ? n.lat : round1km(n.lat), lon = infra ? n.lon : round1km(n.lon);
    features.push({ type: "Feature", id: n.id, geometry: { type: "Point", coordinates: [lon, lat] },
      properties: scrub({ lweb_kind: "node", id: n.id, lweb: nodeAddress(n.id), net: n.net, infra, name: infra ? n.name ?? null : null, kind: n.kind,
        precision_km: infra ? n.precision_km ?? 0.01 : 1, seen: n.seen ?? null }) });
  }
  for (const e of graph.edges) {
    const a = graph.nodes.get(e.a), b = graph.nodes.get(e.b); if (!a || !b) continue;
    const pt = n => n.infra ? [n.lon, n.lat] : [round1km(n.lon), round1km(n.lat)];
    const observed = e.state?.grade === "observed";
    features.push({ type: "Feature", geometry: { type: "LineString", coordinates: [pt(a), pt(b)] },
      properties: scrub({ lweb_kind: observed ? "observed-edge" : "estimated-edge", a: e.a, b: e.b, grade: e.state?.grade || e.grade, kind: e.kind, km: e.km ?? null,
        count: e.count ?? null, first_seen: e.first_seen ?? null, seen: e.seen ?? null, carriers: e.carriers, resolution: e.resolution, directed: !!e.directed,
        confidence: e.state ? Math.round(e.state.confidence * 1000) / 1000 : null }) });
  }
  for (const p of packets) {
    const rec = redactRecord(p.record, p.resolved), bytes = encodeRecord(rec);
    const coords = p.resolved.map(r => r.id && graph.nodes.get(r.id)).filter(n => n && n.infra).map(n => [n.lon, n.lat]);
    features.push({ type: "Feature", geometry: coords.length >= 2 ? { type: "LineString", coordinates: coords } : null,
      properties: { lweb_kind: "path-record", n: p.n, when: Math.floor(p.when / 1000), kind: p.kind, carrier: p.carrier, record: hex(bytes), lweb: pathAddress(bytes),
        hops: rec.hops.map((h, k) => ({ carrier: h.carrier, id: hex(h.id), node: p.resolved[k]?.id && graph.nodes.get(p.resolved[k].id)?.infra ? p.resolved[k].id : null,
          how: p.resolved[k]?.how ?? null, t_ms: h.tMs, snr: h.snr, rssi: h.rssi })) } });
  }
  return { type: "FeatureCollection", lweb: { schema: GEOJSON_SCHEMA, map: mapAddress(), snapshot_built: graph.snapshot?.built ?? null, exported: new Date(now).toISOString(),
    note: "Receive-only evidence. Personal devices unnamed and rounded to ~1 km. No Find My identifiers. Observed = heard by this Canoe's own radio." ,
    spaces: spaces.map(s => ({ name: s.name, lweb: spaceAddress(s), url: s.url })) }, features };
}

/* ---------- import ---------- */
/** Accepts our GeoJSON export, a path-records file ({schema: lweb.path-records/1, records}), a
 *  generic GeoJSON with LineStrings whose properties name two known node ids (a, b), or raw
 *  record bytes. Returns {records: [{bytes, record, kind, when}], edges: [{a,b,...}], skipped}.
 *  Imported evidence is somebody else's receiver: callers grade it "reported", never "observed". */
export function importData(input, { knownIds = null } = {}) {
  const out = { records: [], edges: [], skipped: 0, format: null };
  const addRecord = (h, meta = {}) => { try { const bytes = typeof h === "string" ? fromHex(h) : h; const record = decodeRecord(bytes);
    out.records.push({ bytes: encodeRecord(record), record, kind: String(meta.kind || "imported").slice(0, 40), when: Number(meta.when) * 1000 || null }); } catch { out.skipped++; } };
  if (input instanceof Uint8Array) { out.format = "record-bytes"; addRecord(input); return out; }
  let d = input; if (typeof d === "string") { try { d = JSON.parse(d); } catch { throw Error("ERR_IMPORT_FORMAT"); } }
  if (d && d.schema === RECORDS_SCHEMA && Array.isArray(d.records)) { out.format = RECORDS_SCHEMA; for (const r of d.records.slice(0, 2000)) addRecord(typeof r === "string" ? r : r.hex || r.record, r); return out; }
  if (!d || d.type !== "FeatureCollection" || !Array.isArray(d.features)) throw Error("ERR_IMPORT_FORMAT");
  out.format = d.lweb?.schema === GEOJSON_SCHEMA ? GEOJSON_SCHEMA : "geojson";
  for (const f of d.features.slice(0, 20000)) {
    const p = f && f.properties || {};
    if (p.lweb_kind === "path-record" && typeof p.record === "string") { addRecord(p.record, p); continue; }
    if (f?.geometry?.type === "LineString" && typeof p.a === "string" && typeof p.b === "string" && ID_RE.test(p.a) && ID_RE.test(p.b)) {
      if (knownIds && (!knownIds.has(p.a) || !knownIds.has(p.b))) { out.skipped++; continue; }
      out.edges.push({ a: p.a, b: p.b, kind: p.lweb_kind === "observed-edge" ? "imported-observed" : "imported-" + String(p.kind || "edge").slice(0, 30),
        source_grade: String(p.grade || ""), count: Number(p.count) || null, seen: Number(p.seen) || null, km: Number(p.km) || null, directed: false });
      continue;
    }
    if (p.lweb_kind !== "node") out.skipped++;       // nodes come from the snapshot, never from a file
  }
  return out;
}
export function recordsFile(packets) {
  return { schema: RECORDS_SCHEMA, records: packets.map(p => ({ hex: hex(encodeRecord(redactRecord(p.record, p.resolved))), kind: p.kind, when: Math.floor(p.when / 1000), ...(p.band ? { band: p.band } : {}) })) };
}
