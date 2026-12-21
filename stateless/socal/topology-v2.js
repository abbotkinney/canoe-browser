/* Canoe topology v2: evidence-graded edges with time decay, honest route labels,
 * snapshot freshness, and the live own-node (MNP overlay) view.
 * Pure module: no DOM, no network. The page and the tests both use it.
 * Snapshot schema: lweb.topology.snapshot/2 (hark-lweb topology/socal_crawl.py). */

export const GRADES = Object.freeze({
  observed:  {rank: 0, label: "Observed (our receiver)", confidence: 1.00, halfLifeMs: 60 * 60e3,        width: 3.2, dash: []},
  reported:  {rank: 1, label: "Reported (traceroute / neighbor / iGate)", confidence: 0.80, halfLifeMs: 24 * 3600e3, width: 2.4, dash: []},
  overlay:   {rank: 2, label: "Our overlay link (live)", confidence: 0.95, halfLifeMs: 2 * 60e3,          width: 2.8, dash: [10, 4]},
  plausible: {rank: 3, label: "RF-plausible (link budget)", confidence: 0.35, halfLifeMs: 7 * 86400e3,   width: 1.4, dash: [6, 4]},
  inferred:  {rank: 4, label: "Inferred (weak)", confidence: 0.15, halfLifeMs: 3 * 86400e3,             width: 1.0, dash: [2, 5]}
});
export const GRADE_ORDER = Object.keys(GRADES);
export const STALE_BELOW = 0.05;
export const NETS = Object.freeze({meshtastic: "Meshtastic", meshcore: "MeshCore", aprs: "APRS", nwr: "NOAA NWR"});

const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

/** Older bluebox.socal/1 snapshots (v1) become v2-shaped; every v1 guess is graded "inferred". */
export function normalizeSnapshot(s) {
  if (!s || typeof s !== "object") throw new Error("snapshot is not an object");
  if (s.schema === "lweb.topology.snapshot/2") return s;
  if (s.schema !== "bluebox.socal/1") throw new Error("unknown snapshot schema " + s.schema);
  const builtTs = Math.floor(Date.parse(s.built) / 1000) || 0;
  return {
    schema: "lweb.topology.snapshot/2", built: s.built, built_ts: builtTs, bbox: s.bbox, receive_only: true,
    sources: Object.fromEntries(Object.keys(s.sources || {}).map(k => [k, {status: "ok", fetched_at: s.built, url: s.sources[k]}])),
    nodes: s.nodes.map(n => ({id: n.id, net: n.net, infra: !!n.infra, name: n.infra ? n.name : null, kind: n.kind,
      lat: n.lat, lon: n.lon, precision_km: n.infra ? 0.01 : 1, radio: n.radio, radio_assumed: !!n.radio_assumed, seen: n.seen, sources: [n.net]})),
    edges: (s.links || []).map(l => ({a: l.a, b: l.b, km: l.km, seen: l.seen,
      grade: l.kind === "observed" ? "reported" : "inferred", kind: l.kind === "observed" ? "aprs-igate-heard" : "nearest-5 (v1)",
      directed: l.kind === "observed", source: "v1"})),
    counts: null, legacy: true
  };
}

export function edgeState(edge, nowMs) {
  const g = GRADES[edge.grade] ? edge.grade : "inferred", rule = GRADES[g];
  const seenMs = edge.last_seen_ms ?? (edge.seen != null ? Number(edge.seen) * 1000 : nowMs);
  const age = Math.max(0, nowMs - seenMs);
  const decay = Math.pow(0.5, age / rule.halfLifeMs);
  const confidence = clamp(rule.confidence * decay, 0, 1);
  return {grade: g, label: rule.label, age_ms: age, confidence, stale: confidence < STALE_BELOW,
    opacity: 0.18 + 0.82 * confidence,
    cost: (Number(edge.km) || 0) + 4 + (1 - confidence) * 40};
}

export function buildGraph(snapshot, nowMs = Date.now()) {
  const s = normalizeSnapshot(snapshot);
  const nodes = new Map(s.nodes.map(n => [String(n.id), n]));
  const edges = [];
  for (const e of s.edges || []) {
    const a = String(e.a), b = String(e.b);
    if (a === b || !nodes.has(a) || !nodes.has(b)) continue;
    edges.push({...e, a, b, state: edgeState(e, nowMs)});
  }
  const counts = Object.fromEntries(GRADE_ORDER.map(g => [g, 0]));
  for (const e of edges) counts[e.state.grade]++;
  return {snapshot: s, nodes, edges, counts, nowMs};
}

/** Dijkstra over the same edges the map draws. Stale edges and hidden grades/nets are skipped.
 * A route is "observed" only when every hop is an observed edge (or a live, verified overlay
 * hop); anything else is labeled an estimate, with the weakest grade named. */
export function findRoute(graph, from, to, {grades = GRADE_ORDER, nets = null} = {}) {
  const allow = new Set(grades), start = String(from), end = String(to);
  if (!graph.nodes.has(start) || !graph.nodes.has(end)) return null;
  const okNode = id => !nets || nets.has(graph.nodes.get(id)?.net);
  const adj = new Map();
  for (const e of graph.edges) {
    if (e.state.stale || !allow.has(e.state.grade) || !okNode(e.a) || !okNode(e.b)) continue;
    (adj.get(e.a) || adj.set(e.a, []).get(e.a)).push([e.b, e]);
    if (!e.directed) (adj.get(e.b) || adj.set(e.b, []).get(e.b)).push([e.a, e]);
  }
  const dist = new Map([[start, 0]]), prev = new Map(), done = new Set();
  for (;;) {
    let u = null, best = Infinity;
    for (const [id, d] of dist) if (!done.has(id) && d < best) { u = id; best = d; }
    if (u === null || u === end) break;
    done.add(u);
    for (const [v, e] of adj.get(u) || []) {
      const nd = best + e.state.cost;
      if (nd < (dist.get(v) ?? Infinity)) { dist.set(v, nd); prev.set(v, [u, e]); }
    }
  }
  if (!dist.has(end)) return null;
  const hops = [], ids = [end];
  for (let cur = end; cur !== start;) { const [p, e] = prev.get(cur); hops.unshift(e); ids.unshift(p); cur = p; }
  return {nodes: ids, edges: hops, cost: dist.get(end), ...routeLabel(hops)};
}

export function routeLabel(hops) {
  const byGrade = {};
  for (const e of hops) byGrade[e.state.grade] = (byGrade[e.state.grade] || 0) + 1;
  const observed = hops.length > 0 && hops.every(e => e.state.grade === "observed" || (e.state.grade === "overlay" && e.live_verified));
  const weakest = hops.reduce((w, e) => GRADES[e.state.grade].rank > GRADES[w].rank ? e.state.grade : w, "observed");
  const parts = GRADE_ORDER.filter(g => byGrade[g]).map(g => `${byGrade[g]} ${g}`);
  return {observed, label: observed ? "Observed route" : "Estimate", weakest, byGrade,
    summary: (observed ? "Observed route: every hop heard by our own receivers. " :
      "Estimate, not a working route: ") + parts.join(", ") + (hops.length === 1 ? " hop" : " hops") +
      (observed ? "" : ". Weakest evidence: " + weakest + ". Third-party nodes are receive-only; this is not permission to relay.")};
}

export function snapshotAge(snapshot, nowMs = Date.now()) {
  const ts = Number(snapshot.built_ts) * 1000 || Date.parse(snapshot.built) || 0;
  const ms = Math.max(0, nowMs - ts);
  return {ms, level: ms < 8 * 3600e3 ? "fresh" : ms < 48 * 3600e3 ? "aging" : "old", text: ago(ms)};
}

export function ago(ms) {
  const m = Math.round(ms / 60e3);
  if (m < 1) return "just now";
  if (m < 60) return m + " min ago";
  const h = Math.round(m / 60);
  if (h < 48) return h + " h ago";
  return Math.round(h / 24) + " days ago";
}

export function sourceRows(snapshot, nowMs = Date.now()) {
  return Object.entries(snapshot.sources || {}).map(([name, s]) => {
    const t = s.fetched_at ? Date.parse(s.fetched_at) : NaN;
    return {name, status: s.status || "unknown", nodes: s.nodes ?? null,
      age: Number.isFinite(t) ? ago(nowMs - t) : (s.status === "static" ? "static list " + (s.list_date || "") : "never"),
      ageMs: Number.isFinite(t) ? nowMs - t : null, detail: s.detail || s.note || ""};
  });
}

/** Choose between the bundled snapshot and a cached/refreshed one: the newest valid wins. */
export function newestSnapshot(...candidates) {
  let best = null;
  for (const c of candidates) {
    if (!c) continue;
    let s; try { s = normalizeSnapshot(c); } catch { continue; }
    const t = Number(s.built_ts) || Date.parse(s.built) / 1000 || 0;
    if (!best || t > best.t) best = {s, t};
  }
  return best?.s || null;
}

/** The band router's sanitized overlay view (lweb.overlay.view/1) -> rows for the "Your nodes" panel.
 * Our own links count as grade "overlay"; a direct path with a measured RTT is live-verified. */
export function overlayRows(view, nowMs = Date.now()) {
  if (!view || view.schema !== "lweb.overlay.view/1") return {ok: false, rows: [], events: [], edges: []};
  const rows = (view.peers || []).map(p => {
    const lastSeenS = p.last_direct_rx_ago_s ?? (p.last_mailbox_rx ? Math.max(0, nowMs / 1000 - p.last_mailbox_rx) : null);
    return {id: String(p.bridge_id), via: p.via, state: p.state, path: p.path, pathClass: p.path_class,
      rttMs: p.rtt_ms, lastSeen: lastSeenS == null ? "never" : ago(lastSeenS * 1000), lastSeenS,
      reason: p.reason || ""};
  });
  const events = (view.events || []).slice(-10).reverse().map(e => ({
    when: e.t ? ago(Math.max(0, nowMs - e.t * 1000)) : "", peer: String(e.peer), from: e.from, to: e.to, reason: e.reason,
    fallback: e.from === "direct" && e.to !== "direct"}));
  const edges = rows.map(r => ({a: "me", b: "peer:" + r.id, grade: "overlay", kind: r.path === "direct" ? "mnpo-v3-direct" : "mailbox",
    live_verified: r.path === "direct" && r.rttMs != null, last_seen_ms: r.lastSeenS == null ? 0 : nowMs - r.lastSeenS * 1000}));
  return {ok: true, me: view.me, mailbox: view.mailbox, linkbridge: view.linkbridge, rows, events, edges};
}

export const ROUTER_URL = "ws://127.0.0.1:8915/";   // loopback only; no path, no query, no token

/** Read-only connector to the local band router. Off until connect() is called. */
export function makeOverlayConnector(WebSocketImpl, {url = ROUTER_URL, pollMs = 2000, onView, onState} = {}) {
  if (!/^ws:\/\/127\.0\.0\.1:\d+\/$/.test(url)) throw new Error("router URL must be ws://127.0.0.1:<port>/ with no path or query");
  let ws = null, timer = null, wanted = false;
  const nodeId = () => Array.from(crypto.getRandomValues(new Uint8Array(8)), b => b.toString(16).padStart(2, "0")).join("");
  function stop(reason = "off") {
    wanted = false; clearInterval(timer); timer = null;
    if (ws) { try { ws.close(); } catch {} ws = null; }
    onState?.(reason);
  }
  function connect() {
    if (ws) return;
    wanted = true; onState?.("connecting");
    let s;
    try { s = new WebSocketImpl(url); } catch (e) { onState?.("error: " + e.message); wanted = false; return; }
    ws = s;
    s.onopen = () => s.send(JSON.stringify({hello: 1, node: nodeId(), kind: "view"}));
    s.onmessage = ev => {
      if (typeof ev.data !== "string") return;
      let m; try { m = JSON.parse(ev.data); } catch { return; }
      if (m.ok === 1 && m.kind === "view") {
        onState?.("connected");
        const ask = () => s.readyState === 1 && s.send(JSON.stringify({overlay: 1}));
        ask(); timer = setInterval(ask, pollMs);
      } else if (m.overlay) onView?.(m.overlay);
      else if (m.drop) onState?.("router refused: " + m.drop);
    };
    s.onerror = () => onState?.("router not reachable on 127.0.0.1:8915");
    s.onclose = ev => { clearInterval(timer); timer = null; ws = null;
      if (wanted) onState?.(ev.code === 1008 ? "router refused: " + (ev.reason || "policy") : "router not reachable on 127.0.0.1:8915"); };
  }
  return {connect, stop, get connected() { return !!ws && ws.readyState === 1; }};
}
