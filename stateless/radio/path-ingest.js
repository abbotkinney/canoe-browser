// Receive-only path ingest: turns what our OWN radio hears into delivery-path records and
// OBSERVED edges. Nothing here transmits; nothing here asks a third-party node for anything
// (no MeshCore trace, no Meshtastic traceroute request). It only reads frames the companion /
// node already hands to the phone app.
//   MeshCore companion: PUSH_CODE_LOG_RX_DATA 0x88 (raw packet: header, path_len, path hashes),
//     RESP_CODE_CHANNEL_DATA_RECV 0x1b (path_len only), PUSH_CODE_TRACE_DATA 0x89.
//     Formats: MeshCore src/Packet.cpp, examples/companion_radio/MyMesh.cpp, meshcore.js packet.js.
//   Meshtastic: FromRadio.packet (MeshPacket: from, hop_start, hop_limit, relay_node, rx_snr,
//     rx_rssi, via_mqtt) and TRACEROUTE_APP (70) RouteDiscovery responses. Formats: mesh.proto.
import { hop, gapHop, makeRecord, encode, decode, hex, u32, CARRIER } from "./path-record.js";

/* ===================== MeshCore ===================== */
export const MC = Object.freeze({
  ROUTE: { TRANSPORT_FLOOD: 0, FLOOD: 1, DIRECT: 2, TRANSPORT_DIRECT: 3 },
  TYPE: { REQ: 0, RESPONSE: 1, TXT_MSG: 2, ACK: 3, ADVERT: 4, GRP_TXT: 5, GRP_DATA: 6, ANON_REQ: 7, PATH: 8, TRACE: 9, MULTIPART: 10, CONTROL: 11, RAW_CUSTOM: 15 },
  PUSH_LOG_RX_DATA: 0x88, PUSH_TRACE_DATA: 0x89, RESP_CHANNEL_DATA_RECV: 0x1b, MAX_PATH_SIZE: 64,
});
const TYPE_NAME = Object.fromEntries(Object.entries(MC.TYPE).map(([k, v]) => [v, k]));

/** Parse one raw MeshCore over-the-air packet (Packet::readFrom). Returns null if malformed. */
export function parseMeshCorePacket(raw) {
  const b = raw instanceof Uint8Array ? raw : Uint8Array.from(raw);
  if (b.length < 2) return null;
  let i = 0; const header = b[i++], routeType = header & 3, payloadType = (header >> 2) & 15, version = (header >> 6) & 3;
  let transport = null;
  if (routeType === MC.ROUTE.TRANSPORT_FLOOD || routeType === MC.ROUTE.TRANSPORT_DIRECT) {
    if (i + 4 > b.length) return null; transport = [b[i] | (b[i + 1] << 8), b[i + 2] | (b[i + 3] << 8)]; i += 4;
  }
  if (i >= b.length) return null;
  const pathLen = b[i++], hashSize = (pathLen >> 6) + 1, hashCount = pathLen & 63;
  if (hashSize === 4 || hashCount * hashSize > MC.MAX_PATH_SIZE) return null;
  if (i + hashCount * hashSize >= b.length) return null;            // payload must be non-empty
  const path = []; for (let k = 0; k < hashCount; k++) path.push(b.slice(i + k * hashSize, i + (k + 1) * hashSize));
  i += hashCount * hashSize;
  return { header, routeType, payloadType, payloadTypeName: TYPE_NAME[payloadType] || null, version, transport, pathLen, hashSize, hashCount, path,
    flood: routeType === MC.ROUTE.FLOOD || routeType === MC.ROUTE.TRANSPORT_FLOOD, payload: b.slice(i) };
}
/** PUSH_CODE_LOG_RX_DATA: [0x88][snr*4 i8][rssi i8][raw packet]. */
export function parseRxLog(f) {
  if (!f || f[0] !== MC.PUSH_LOG_RX_DATA || f.length < 4) return null;
  const packet = parseMeshCorePacket(f.subarray(3));
  return { snr: ((f[1] << 24) >> 24) / 4, rssi: (f[2] << 24) >> 24, raw: f.slice(3), packet };
}
/** PUSH_CODE_TRACE_DATA (firmware v1.11+ layout): [0x89][0][path_len][flags][tag u32LE][auth u32LE]
 *  [path_hashes: path_len bytes][path_snrs: path_len>>path_sz bytes][final snr]. path_sz = flags & 3. */
export function parseTraceData(f) {
  if (!f || f[0] !== MC.PUSH_TRACE_DATA || f.length < 12) return null;
  const pathLen = f[2], flags = f[3], sz = flags & 3, hashSize = 1 << sz, n = pathLen >> sz;
  if (f.length < 12 + pathLen + n + 1) return null;
  const tag = (f[4] | f[5] << 8 | f[6] << 16 | f[7] << 24) >>> 0, auth = (f[8] | f[9] << 8 | f[10] << 16 | f[11] << 24) >>> 0;
  const hashes = [], snrs = [];
  for (let k = 0; k < n; k++) { hashes.push(f.slice(12 + k * hashSize, 12 + (k + 1) * hashSize)); snrs.push(((f[12 + pathLen + k] << 24) >> 24) / 4); }
  return { pathLen, flags, hashSize, tag, auth, hashes, snrs, lastSnr: ((f[12 + pathLen + n] << 24) >> 24) / 4 };
}
/** RESP_CODE_CHANNEL_DATA_RECV: [0x1b][snr*4][0][0][chan][path_len|0xFF][type u16LE][len][data]. */
export function parseChannelDataRecv(f) {
  if (!f || f[0] !== MC.RESP_CHANNEL_DATA_RECV || f.length < 9) return null;
  const n = f[8]; if (9 + n > f.length) return null;
  return { snr: ((f[1] << 24) >> 24) / 4, channel: f[4], pathLen: f[5], direct: f[5] === 0xff, hops: f[5] === 0xff ? null : f[5] & 63,
    dataType: f[6] | (f[7] << 8), payload: f.slice(9, 9 + n) };
}

const selfHop = (self, now, t0, q = {}) => hop({ carrier: "canoe", id: self, tMs: now - t0 * 1000, snr: q.snr ?? null, rssi: q.rssi ?? null });

/** A flood packet's path field is the ordered list of repeaters (each appends its hash).
 *  ADVERT payloads start with the origin's 32-byte public key, so the origin is known too. */
export function recordFromMeshCore(rx, { self, now }) {
  const p = rx.packet; if (!p) return null;
  const t0 = Math.floor(now / 1000), hops = [];
  if (!p.flood) return { kind: "direct", record: null, packet: p };     // a direct path lists hops still to go, not hops taken
  if (p.payloadType === MC.TYPE.ADVERT && p.payload.length >= 32) hops.push(hop({ carrier: "meshcore", id: p.payload.slice(0, 4) }));
  for (const h of p.path) hops.push(hop({ carrier: "meshcore", id: h }));
  hops.push(selfHop(self, now, t0, rx));
  return { kind: "mc-" + (p.payloadTypeName || p.payloadType).toLowerCase(), origin: p.payloadType === MC.TYPE.ADVERT ? "advert" : null,
    record: makeRecord({ t0, hops }), packet: p };
}
export function recordFromTrace(tr, { self, now }) {
  const t0 = Math.floor(now / 1000);
  const hops = tr.hashes.map((h, k) => hop({ carrier: "meshcore", id: h, snr: tr.snrs[k] }));
  hops.push(selfHop(self, now, t0, { snr: tr.lastSnr }));
  return { kind: "mc-trace", record: makeRecord({ t0, hops }) };
}

/* ===================== Meshtastic ===================== */
// Protobuf reader that keeps negative int32 (10-byte varints) exact.
function* pbFields(b) {
  let i = 0;
  const rv = () => { let r = 0n, s = 0n, x; do { x = b[i++]; if (x === undefined) throw Error("truncated"); r |= BigInt(x & 127) << s; s += 7n; } while (x & 128); return r; };
  while (i < b.length) {
    const k = Number(rv()), f = k >> 3, w = k & 7;
    if (w === 0) yield [f, w, rv()];
    else if (w === 2) { const n = Number(rv()); if (i + n > b.length) throw Error("truncated"); yield [f, w, b.subarray(i, i + n)]; i += n; }
    else if (w === 5) { if (i + 4 > b.length) throw Error("truncated"); const v = (b[i] | b[i + 1] << 8 | b[i + 2] << 16 | b[i + 3] << 24) >>> 0; i += 4; yield [f, w, v]; }
    else if (w === 1) { if (i + 8 > b.length) throw Error("truncated"); i += 8; }
    else throw Error("unsupported wire type " + w);
  }
}
const int32 = v => Number(BigInt.asIntN(32, v)), uint = v => Number(BigInt.asUintN(32, v));
const f32 = v => new DataView(Uint32Array.of(v).buffer).getFloat32(0, true);
function packedFixed32(v, w) { if (w === 5) return [v]; const o = []; for (let i = 0; i + 4 <= v.length; i += 4) o.push((v[i] | v[i + 1] << 8 | v[i + 2] << 16 | v[i + 3] << 24) >>> 0); return o; }
function packedVarints(v, w) { if (w === 0) return [int32(v)]; const o = []; let i = 0;
  while (i < v.length) { let r = 0n, s = 0n, x; do { x = v[i++]; if (x === undefined) throw Error("truncated"); r |= BigInt(x & 127) << s; s += 7n; } while (x & 128); o.push(int32(r)); }
  return o; }

export function decodeMeshPacket(b) {
  const p = { from: 0, to: 0, channel: 0, id: 0, rxTime: 0, rxSnr: null, rxRssi: null, hopLimit: 0, hopStart: 0, wantAck: false, viaMqtt: false,
    relayNode: 0, nextHop: 0, decoded: null, encrypted: false };
  for (const [f, w, v] of pbFields(b)) {
    if (f === 1 && w === 5) p.from = v; else if (f === 2 && w === 5) p.to = v; else if (f === 3 && w === 0) p.channel = uint(v);
    else if (f === 4 && w === 2) p.decoded = decodeData(v); else if (f === 5 && w === 2) p.encrypted = true;
    else if (f === 6 && w === 5) p.id = v; else if (f === 7 && w === 5) p.rxTime = v; else if (f === 8 && w === 5) p.rxSnr = f32(v);
    else if (f === 9 && w === 0) p.hopLimit = uint(v); else if (f === 10 && w === 0) p.wantAck = !!v; else if (f === 12 && w === 0) p.rxRssi = int32(v);
    else if (f === 14 && w === 0) p.viaMqtt = !!v; else if (f === 15 && w === 0) p.hopStart = uint(v);
    else if (f === 18 && w === 0) p.nextHop = uint(v); else if (f === 19 && w === 0) p.relayNode = uint(v);
  }
  return p;
}
export function decodeData(b) {
  const d = { portnum: 0, payload: new Uint8Array(), wantResponse: false, dest: 0, source: 0, requestId: 0, replyId: 0, bitfield: 0 };
  for (const [f, w, v] of pbFields(b)) {
    if (f === 1 && w === 0) d.portnum = uint(v); else if (f === 2 && w === 2) d.payload = v.slice(); else if (f === 3 && w === 0) d.wantResponse = !!v;
    else if (f === 4 && w === 5) d.dest = v; else if (f === 5 && w === 5) d.source = v; else if (f === 6 && w === 5) d.requestId = v;
    else if (f === 7 && w === 5) d.replyId = v; else if (f === 9 && w === 0) d.bitfield = uint(v);
  }
  return d;
}
/** FromRadio -> {packet} (field 2) with every routing field, or {packet: null}. */
export function decodeFromRadioFull(b) {
  for (const [f, w, v] of pbFields(b)) if (f === 2 && w === 2) return { packet: decodeMeshPacket(v) };
  return { packet: null };
}
/** RouteDiscovery: route / route_back are node nums (fixed32, packed); snr_* are int32 quarter-dB, -128 = unknown. */
export function decodeRouteDiscovery(b) {
  const r = { route: [], snrTowards: [], routeBack: [], snrBack: [] };
  for (const [f, w, v] of pbFields(b)) {
    if (f === 1) r.route.push(...packedFixed32(v, w)); else if (f === 3) r.routeBack.push(...packedFixed32(v, w));
    else if (f === 2) r.snrTowards.push(...packedVarints(v, w)); else if (f === 4) r.snrBack.push(...packedVarints(v, w));
  }
  return r;
}
export const TRACEROUTE_APP = 70, PRIVATE_APP = 256, MT_BROADCAST = 0xffffffff;
const mtSnr = q => (q == null || q === -128 ? null : q / 4);

/** Hops for one received Meshtastic packet: origin, the relays the carrier hides (a gap of
 *  hop_start - hop_limit - 1), the last relay (relay_node is only its low byte), and us. */
export function recordFromMeshtastic(p, { self, now }) {
  const t0 = Math.floor(now / 1000), hops = [hop({ carrier: "meshtastic", id: p.from })];
  const taken = p.hopStart ? Math.max(0, p.hopStart - p.hopLimit) : null;
  if (taken === null) hops.push(gapHop(1));                                // firmware too old to say; at least unknown
  else if (taken > 0) {
    const relay = p.relayNode & 255;
    if (relay && relay !== (p.from & 255)) { if (taken > 1) hops.push(gapHop(taken - 1)); hops.push(hop({ carrier: "meshtastic", id: Uint8Array.of(relay) })); }
    else hops.push(gapHop(taken));
  }
  hops.push(selfHop(self, now, t0, { snr: p.rxSnr, rssi: p.rxRssi }));
  return { kind: p.decoded?.portnum === TRACEROUTE_APP ? "mt-traceroute-packet" : "mt-packet", record: makeRecord({ t0, hops }), hopsTaken: taken, viaMqtt: p.viaMqtt };
}
/** A traceroute RESPONSE we happened to receive (we never send the request). The response comes
 *  from the traced node (p.from) to the requester (p.to): towards = to -> route... -> from. */
export function recordsFromTraceroute(p, { now }) {
  if (!p.decoded || p.decoded.portnum !== TRACEROUTE_APP || !p.decoded.requestId) return [];
  const rd = decodeRouteDiscovery(p.decoded.payload), t0 = Math.floor(now / 1000), out = [];
  const towards = [p.to, ...rd.route, p.from];
  if (p.to !== MT_BROADCAST) out.push({ kind: "mt-traceroute", dir: "towards",
    record: makeRecord({ t0, hops: towards.map((n, k) => hop({ carrier: "meshtastic", id: n, snr: k ? mtSnr(rd.snrTowards[k - 1]) : null })) }) });
  if (rd.routeBack.length || rd.snrBack.length) {
    const back = [p.from, ...rd.routeBack, p.to];
    out.push({ kind: "mt-traceroute", dir: "back", record: makeRecord({ t0, hops: back.map((n, k) => hop({ carrier: "meshtastic", id: n, snr: k ? mtSnr(rd.snrBack[k - 1]) : null })) }) });
  }
  return out;
}

/** Combine a record that rode inside an L-Web batch with what this carrier exposed on the last
 *  leg and our own receive hop. carrierHops excludes the sender (its own radio does not stamp). */
export function mergeCarried(carried, carrierHops, selfH) {
  return { t0: carried.t0, dropped: carried.dropped, hops: [...carried.hops, ...carrierHops, selfH] };
}

/* ===================== MeshCore receive correlator ===================== */
/** Feeds companion frames; emits {kind, record} for every flood packet heard (0x88) and for
 *  #lweb datagrams (0x1b), pairing a datagram with the raw packet logged just before it. */
export class MeshCoreIngest {
  constructor({ self, channelHash = null, onpath = () => {}, windowMs = 15000 } = {}) {
    this.self = self; this.channelHash = channelHash; this.onpath = onpath; this.windowMs = windowMs; this.recent = [];
  }
  push(f, now = Date.now()) {
    if (f[0] === MC.PUSH_LOG_RX_DATA) {
      const rx = parseRxLog(f); if (!rx?.packet) return null;
      if (rx.packet.payloadType === MC.TYPE.GRP_DATA && (this.channelHash == null || rx.packet.payload[0] === this.channelHash)) {
        this.recent.push({ at: now, rx }); this.recent = this.recent.filter(x => now - x.at < this.windowMs).slice(-8);
      }
      const r = recordFromMeshCore(rx, { self: this.self, now }); if (r?.record) this.onpath(r); return r;
    }
    if (f[0] === MC.PUSH_TRACE_DATA) { const t = parseTraceData(f); if (!t) return null; const r = recordFromTrace(t, { self: this.self, now }); this.onpath(r); return r; }
    if (f[0] === MC.RESP_CHANNEL_DATA_RECV) {
      const m = parseChannelDataRecv(f); if (!m) return null;
      const k = this.recent.findIndex(x => x.rx.packet.flood && x.rx.packet.pathLen === m.pathLen);
      const rx = k >= 0 ? this.recent.splice(k, 1)[0].rx : null;
      return { kind: "mc-lweb", channelData: m, carrierHops: rx ? rx.packet.path.map(h => hop({ carrier: "meshcore", id: h })) : m.hops ? [gapHop(m.hops)] : [],
        q: rx ? { snr: rx.snr, rssi: rx.rssi } : { snr: m.snr } };
    }
    return null;
  }
}

/* ===================== map resolution + observed graph ===================== */
const R_KM = 6371.0088;
export function km(a, b) { const t = Math.PI / 180, dLat = (b.lat - a.lat) * t, dLon = (b.lon - a.lon) * t;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * t) * Math.cos(b.lat * t) * Math.sin(dLon / 2) ** 2; return 2 * R_KM * Math.asin(Math.min(1, Math.sqrt(h))); }

/** Index snapshot nodes so carrier ids can be matched: MeshCore ids are public-key prefixes
 *  ("mc:<hex>"), Meshtastic infrastructure ids are node numbers ("mt:<decimal>"). Personal
 *  devices are hashed in the snapshot ("p:...") and never match. */
export function makeResolver(nodes, { maxKm = 120 } = {}) {
  const all = new Map(), mcByHex = [], mtByNum = new Map(), mtByByte = new Map();
  for (const n of nodes) {
    all.set(n.id, n);
    if (/^mc:[0-9a-f]+$/.test(n.id)) mcByHex.push([n.id.slice(3), n.id]);
    const m = /^mt:(\d+)$/.exec(n.id);
    if (m) { const num = Number(m[1]) >>> 0; mtByNum.set(num, n.id); (mtByByte.get(num & 255) || mtByByte.set(num & 255, []).get(num & 255)).push(n.id); }
  }
  function candidates(h) {
    if (h.carrier === "meshcore") { const p = hex(h.id); return mcByHex.filter(([k]) => k.startsWith(p)).map(x => x[1]); }
    if (h.carrier === "meshtastic") {
      if (h.id.length === 4) { const num = ((h.id[0] << 24) | (h.id[1] << 16) | (h.id[2] << 8) | h.id[3]) >>> 0, id = mtByNum.get(num); return id ? [id] : []; }
      if (h.id.length === 1) return mtByByte.get(h.id[0]) || [];
    }
    return [];
  }
  /** Resolve a whole path: unique matches first, then ambiguous hashes by distance to a
   *  resolved neighbour (within maxKm). Gap hops break adjacency. */
  function resolvePath(hops) {
    const out = hops.map(h => { const c = h.carrier === "gap" ? [] : candidates(h); return { id: c.length === 1 ? c[0] : null, how: c.length === 1 ? "unique" : c.length ? "ambiguous" : "unlisted", candidates: c.length }; });
    const cand = hops.map(h => (h.carrier === "gap" ? [] : candidates(h)));
    for (let changed = true; changed;) {
      changed = false;
      for (let k = 0; k < hops.length; k++) {
        if (out[k].id || cand[k].length < 2) continue;
        const nb = [k - 1, k + 1].filter(j => j >= 0 && j < hops.length && out[j].id && hops[j].carrier !== "gap").map(j => all.get(out[j].id));
        if (!nb.length) continue;
        const scored = cand[k].map(id => [id, Math.min(...nb.map(n => km(n, all.get(id))))]).sort((a, b) => a[1] - b[1]);
        if (scored[0][1] <= maxKm) { out[k] = { id: scored[0][0], how: `nearest of ${cand[k].length}`, candidates: cand[k].length }; changed = true; }
      }
    }
    return out;
  }
  return { candidates, resolvePath, node: id => all.get(id) };
}

/** Observed edges (grade "observed": heard by our own receiver) and the packets that produced
 *  them, in memory only. Imported records use a second graph graded "reported". */
export class ObservedGraph {
  constructor(resolver, { maxPackets = 200, grade = "observed", source = "canoe-rx", kind = "path-ingest" } = {}) { this.resolver = resolver; this.grade = grade; this.source = source; this.kind = kind; this.edges = new Map(); this.packets = []; this.seq = 0; this.maxPackets = maxPackets; }
  add({ record, kind = "packet", carrier = null, when = Date.now(), dir = null, band = null }) {
    const res = this.resolver.resolvePath(record.hops), keys = [];
    for (let k = 0; k + 1 < record.hops.length; k++) {
      const a = res[k].id, b = res[k + 1].id;
      if (!a || !b || a === b || record.hops[k].carrier === "gap" || record.hops[k + 1].carrier === "gap") continue;
      const [x, y] = a < b ? [a, b] : [b, a], key = x + "|" + y;
      let e = this.edges.get(key);
      if (!e) { const na = this.resolver.node(x), nb = this.resolver.node(y);
        e = { a: x, b: y, grade: this.grade, kind: this.kind, source: this.source, directed: false, count: 0, first_seen: Math.floor(when / 1000),
          km: Math.round(km(na, nb) * 10) / 10, carriers: [], resolution: [] }; this.edges.set(key, e); }
      e.count++; e.seen = Math.floor(when / 1000); e.last_seen_ms = when; e.snr_last = record.hops[k + 1].snr ?? e.snr_last ?? null;
      const c = record.hops[k + 1].carrier; if (!e.carriers.includes(c)) e.carriers.push(c);
      const how = [res[k].how, res[k + 1].how].join("/"); if (!e.resolution.includes(how)) e.resolution.push(how);
      if (band) { e.bands = e.bands || []; if (!e.bands.some(x => x.region === band.region && x.preset === band.preset && x.mhz === band.mhz)) e.bands.push(band); }
      keys.push(key);
    }
    const pkt = { n: ++this.seq, when, kind, dir, carrier: carrier || record.hops.find(h => h.carrier !== "canoe" && h.carrier !== "gap")?.carrier || "unknown",
      record, bytes: encode(record), resolved: res, edgeKeys: keys, band };
    this.packets.unshift(pkt); if (this.packets.length > this.maxPackets) this.packets.pop();
    return pkt;
  }
  edgeList() { return [...this.edges.values()].map(e => ({ ...e, carriers: [...e.carriers], resolution: [...e.resolution], ...(e.bands ? { bands: [...e.bands] } : {}) })); }
}

export { decode as decodeRecord, encode as encodeRecord, CARRIER, u32 };
