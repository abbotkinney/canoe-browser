import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { GRADES, GRADE_ORDER, edgeState, buildGraph, findRoute, routeLabel, snapshotAge, sourceRows,
  newestSnapshot, normalizeSnapshot, overlayRows, makeOverlayConnector, ROUTER_URL } from "../socal/topology-v2.js";

const read = p => fs.readFileSync(new URL(p, import.meta.url), "utf8");
const NOW = 1_800_000_000_000;
const node = (id, extra = {}) => ({id, net: "meshcore", infra: true, name: id, kind: "repeater", lat: 34, lon: -118,
  precision_km: 0.01, radio: "x", radio_assumed: false, seen: NOW / 1000, sources: ["meshcore"], ...extra});
const snap = (edges, nodes = ["a", "b", "c", "d"].map(x => node(x)), built_ts = NOW / 1000) =>
  ({schema: "lweb.topology.snapshot/2", built: new Date(built_ts * 1000).toISOString(), built_ts, bbox: [32.5, 35.8, -121, -114.1],
    sources: {meshcore: {status: "ok", fetched_at: new Date(built_ts * 1000).toISOString(), nodes: 4}}, nodes, edges});
const E = (a, b, grade, km = 1, seen = NOW / 1000, extra = {}) => ({a, b, grade, km, seen, kind: "t", directed: false, ...extra});

test("grades are ordered strongest first, each with its own decay", () => {
  assert.deepEqual(GRADE_ORDER, ["observed", "reported", "overlay", "plausible", "inferred"]);
  for (let i = 1; i < GRADE_ORDER.length; i++) assert.ok(GRADES[GRADE_ORDER[i]].rank > GRADES[GRADE_ORDER[i - 1]].rank);
  assert.ok(GRADES.plausible.confidence > GRADES.inferred.confidence);
});

test("time decay halves confidence per half-life and marks old edges stale", () => {
  const fresh = edgeState(E("a", "b", "reported"), NOW);
  const day = edgeState(E("a", "b", "reported", 1, NOW / 1000 - 86400), NOW);
  assert.ok(Math.abs(day.confidence - fresh.confidence / 2) < 1e-9);
  assert.equal(fresh.stale, false);
  assert.equal(edgeState(E("a", "b", "inferred", 1, NOW / 1000 - 30 * 86400), NOW).stale, true);
  assert.ok(edgeState(E("a", "b", "inferred"), NOW).cost > edgeState(E("a", "b", "reported"), NOW).cost);
  assert.equal(edgeState({a: "a", b: "b", grade: "made-up"}, NOW).grade, "inferred");   // unknown grades never upgrade
});

test("routes are labeled Estimate unless every hop is observed", () => {
  const g = buildGraph(snap([E("a", "b", "observed"), E("b", "c", "observed"), E("c", "d", "plausible")]), NOW);
  const obs = findRoute(g, "a", "c");
  assert.deepEqual(obs.nodes, ["a", "b", "c"]);
  assert.equal(obs.observed, true); assert.equal(obs.label, "Observed route");
  const est = findRoute(g, "a", "d");
  assert.equal(est.observed, false); assert.equal(est.label, "Estimate"); assert.equal(est.weakest, "plausible");
  assert.match(est.summary, /not a working route/); assert.match(est.summary, /receive-only/);
});

test("an overlay hop counts as observed only when live-verified", () => {
  const st = e => ({...e, state: edgeState(e, NOW)});
  assert.equal(routeLabel([st(E("a", "b", "overlay", 1, NOW / 1000, {live_verified: true}))]).observed, true);
  assert.equal(routeLabel([st(E("a", "b", "overlay"))]).observed, false);
  assert.equal(routeLabel([]).observed, false);
});

test("routing respects grade and network filters, stale edges and one-way evidence", () => {
  const nodes = [node("a"), node("b"), node("c", {net: "aprs"}), node("d")];
  const g = buildGraph(snap([E("a", "b", "reported"), E("b", "d", "inferred"), E("a", "c", "reported"), E("c", "d", "reported"),
    E("a", "d", "plausible", 1, NOW / 1000 - 60 * 86400)], nodes), NOW);
  assert.deepEqual(findRoute(g, "a", "d").nodes, ["a", "c", "d"]);                     // stale direct edge skipped
  assert.deepEqual(findRoute(g, "a", "d", {nets: new Set(["meshcore"])}).nodes, ["a", "b", "d"]);
  assert.equal(findRoute(g, "a", "d", {grades: ["reported"], nets: new Set(["meshcore"])}), null);
  const d = buildGraph(snap([E("a", "b", "reported", 1, NOW / 1000, {directed: true})]), NOW);
  assert.ok(findRoute(d, "a", "b")); assert.equal(findRoute(d, "b", "a"), null);
});

test("snapshot age is explicit and per-source rows keep carried/skipped status", () => {
  assert.equal(snapshotAge(snap([]), NOW + 2 * 3600e3).level, "fresh");
  assert.equal(snapshotAge(snap([]), NOW + 20 * 3600e3).level, "aging");
  const old = snapshotAge(snap([]), NOW + 5 * 86400e3); assert.equal(old.level, "old"); assert.equal(old.text, "5 days ago");
  const s = snap([]); s.sources.aprs = {status: "carried", fetched_at: new Date(NOW - 3 * 86400e3).toISOString(), nodes: 20, detail: "no callsign"};
  const rows = sourceRows(s, NOW);
  const aprs = rows.find(r => r.name === "aprs");
  assert.equal(aprs.status, "carried"); assert.equal(aprs.age, "3 days ago"); assert.equal(aprs.detail, "no callsign");
});

test("the newest valid snapshot wins; v1 snapshots are downgraded to inferred guesses", () => {
  const a = snap([], undefined, NOW / 1000 - 3600), b = snap([], undefined, NOW / 1000);
  assert.equal(newestSnapshot(a, null, b, {schema: "junk"}).built_ts, b.built_ts);
  const v1 = {schema: "bluebox.socal/1", built: "2026-12-18T04:19:00+00:00", bbox: [32.5, 35.8, -121, -114.1], sources: {aprs: "APRS-IS"},
    nodes: [{id: "x", net: "aprs", infra: true, name: "X", lat: 34, lon: -118, seen: 1}, {id: "y", net: "meshtastic", infra: false, name: "Bob", lat: 34, lon: -118, seen: 1}],
    links: [{a: "x", b: "y", kind: "inferred", evidence: "inferred", km: 1, seen: 1}, {a: "y", b: "x", kind: "observed", km: 1, seen: 1}]};
  const n = normalizeSnapshot(v1);
  assert.deepEqual(n.edges.map(e => e.grade), ["inferred", "reported"]);
  assert.equal(n.nodes[1].name, null); assert.equal(n.legacy, true);
});

test("overlay view rows: direct vs mailbox, latency, last seen, fallback events", () => {
  const view = {schema: "lweb.overlay.view/1", me: "01234567", mailbox: "up", linkbridge: "off", peers: [
    {bridge_id: 2, via: "mailbox", state: "direct", path: "direct", path_class: "lan", rtt_ms: 3.1, last_direct_rx_ago_s: 0.4, last_mailbox_rx: null},
    {bridge_id: 3, via: "mailbox", state: "mailbox", path: "mailbox", path_class: null, rtt_ms: null, last_direct_rx_ago_s: null, last_mailbox_rx: NOW / 1000 - 120, reason: "direct path lost"}],
    events: [{t: NOW / 1000 - 300, peer: 3, from: "mailbox", to: "direct", reason: "up"}, {t: NOW / 1000 - 125, peer: 3, from: "direct", to: "mailbox", reason: "lost"}]};
  const v = overlayRows(view, NOW);
  assert.equal(v.ok, true);
  assert.deepEqual(v.rows.map(r => [r.id, r.path, r.rttMs, r.lastSeen]), [["2", "direct", 3.1, "just now"], ["3", "mailbox", null, "2 min ago"]]);
  assert.equal(v.events[0].fallback, true); assert.equal(v.events[1].fallback, false);
  assert.deepEqual(v.edges.map(e => [e.grade, e.live_verified]), [["overlay", true], ["overlay", false]]);
  assert.equal(overlayRows({schema: "other"}).ok, false);
});

test("the router connector is loopback-only, path-less, read-only and off until asked", () => {
  assert.equal(ROUTER_URL, "ws://127.0.0.1:8915/");
  for (const bad of ["ws://0.0.0.0:8915/", "ws://localhost:8915/", "ws://127.0.0.1:8915/?token=x", "wss://example.com/", "ws://127.0.0.1:8915/x"])
    assert.throws(() => makeOverlayConnector(class {}, {url: bad}));
  const sent = [], made = [];
  class FakeWS { constructor(u) { made.push(u); this.readyState = 1; FakeWS.last = this; } send(m) { sent.push(JSON.parse(m)); } close() {} }
  const views = [], states = [];
  const c = makeOverlayConnector(FakeWS, {pollMs: 60_000, onView: v => views.push(v), onState: s => states.push(s)});
  assert.equal(made.length, 0);                                                        // nothing opened until connect()
  c.connect(); FakeWS.last.onopen();
  assert.equal(sent[0].kind, "view"); assert.match(sent[0].node, /^[0-9a-f]{16}$/); assert.equal("bands" in sent[0], false);
  FakeWS.last.onmessage({data: JSON.stringify({ok: 1, kind: "view"})});
  assert.deepEqual(sent[1], {overlay: 1});
  FakeWS.last.onmessage({data: JSON.stringify({overlay: {schema: "lweb.overlay.view/1", peers: []}})});
  assert.equal(views.length, 1);
  c.stop(); assert.equal(states.at(-1), "off");
  assert.ok(sent.every(m => !("tune" in m) && !("cap" in m)));
});

test("page wiring: live layer off by default, legend, filters, estimate label, cache-first data", () => {
  const page = read("../socal/index.html");
  assert.match(page, /<input type="checkbox" id="liveToggle">/);                         // not "checked"
  assert.doesNotMatch(page, /id="liveToggle" checked/);
  for (const id of ["netchips", "gradechips", "legend", "srcrows", "snapbadge", "livebadge", "routeFrom", "routeTo"]) assert.match(page, new RegExp(`id="${id}"`));
  assert.match(page, /r\.label\.toUpperCase\(\)/);
  assert.match(page, /caches\.open\(DATA_CACHE\)/);
  assert.doesNotMatch(page, /0\.0\.0\.0|stun:|turn:/i);
  const sw = read("../sw.js");
  assert.match(sw, /canoe-shell-v1\.11\.0/);
  assert.match(sw, /'\.\/socal\/socal-topology\.json','\.\/socal\/topology-v2\.js'/);
  assert.match(sw, /k\.startsWith\('canoe-shell-'\)/);                                    // the data cache survives upgrades
});

test("the bundled snapshot builds and routes", () => {
  const data = JSON.parse(read("../socal/socal-topology.json"));
  const g = buildGraph(data, data.built_ts * 1000);
  assert.ok(g.nodes.size > 500 && g.edges.length > 500);
  assert.equal(g.counts.observed, 0); assert.equal(g.counts.overlay, 0);
  const e = g.edges.find(x => x.state.grade === "reported");
  const r = findRoute(g, e.a, e.b);
  assert.ok(r && r.observed === false && r.label === "Estimate");
});
