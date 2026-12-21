import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { buildGraph, edgeState } from "../socal/topology-v2.js";
import * as X from "../socal/interop.js";
import * as I from "../radio/path-ingest.js";
import * as PR from "../radio/path-record.js";
import { PathListener } from "../radio/path-listen.js";
import { resolveReference } from "../lweb-spec-v1.js";
import { sha256Bytes } from "../sha256.js";

const read = p => fs.readFileSync(new URL(p, import.meta.url), "utf8");
const snap = JSON.parse(read("../socal/socal-topology.json")), V = JSON.parse(read("../radio/path_vectors.json"));
const spaces = JSON.parse(read("../socal/vendor/lweb-spaces.json")).spaces, codexTable = JSON.parse(read("../radio/codex.json"));
const fixture = JSON.parse(read("../lweb-spec-v1.json"));
const hex = u => Buffer.from(u).toString("hex"), bin = h => Uint8Array.from(Buffer.from(h, "hex"));
const NOW = Date.now();

test("map table hash is SHA-256('lweb.map.socal/1')[0:4] and is not a cartridge table", () => {
  assert.equal(X.MAP_TABLE, hex(sha256Bytes(new TextEncoder().encode("lweb.map.socal/1")).slice(0, 4)));
  assert.equal(X.MAP_TABLE, "8e59da20");
  assert.throws(() => resolveReference(X.mapAddress(), fixture.registry));              // cartridge resolver does not own it
  assert.notEqual(X.parseMapAddress("lweb://" + fixture.cartridge.table_hash), undefined);
  assert.equal(X.parseMapAddress("lweb://" + fixture.cartridge.table_hash + "/a/0"), null);   // falls through to the cartridge
});

test("every node and Space has an lweb:// address that parses back to it", () => {
  const ids = snap.nodes.map(n => n.id);
  for (const id of ids) { const a = X.nodeAddress(id), r = X.parseMapAddress(a); assert.equal(r.kind, "node"); assert.equal(r.id, id); assert.match(a, /^lweb:\/\/8e59da20\/n\//); }
  const slugs = new Set();
  for (const s of spaces) { const a = X.spaceAddress(s), r = X.parseMapAddress(a); assert.equal(r.kind, "space"); slugs.add(r.slug); }
  assert.equal(slugs.size, spaces.length, "space slugs are unique");
  assert.deepEqual(X.parseMapAddress("@socal"), { kind: "map", address: "lweb://8e59da20" });
  assert.equal(X.parseMapAddress("#lweb=8e59da20/n/mc/46f3e549c8e88f63").id, "mc:46f3e549c8e88f63");
  assert.equal(X.parseMapAddress("@socal/n/mt/1028937881").id, "mt:1028937881");
  assert.throws(() => X.parseMapAddress("lweb://8e59da20/x/y"), e => e.code === "ERR_SYNTAX");
  assert.equal(X.mapFragment(X.parseMapAddress(X.nodeAddress("mc:46f3e549c8e88f63"))), "#node=mc%3A46f3e549c8e88f63");
  assert.deepEqual(X.parseMapFragment("#node=mc%3A46f3e549c8e88f63"), { kind: "node", id: "mc:46f3e549c8e88f63" });
  // no tokens or query strings: addresses are path-only
  for (const a of [X.mapAddress(), X.nodeAddress("p:195e9eec935d"), X.spaceAddress(spaces[0])]) assert.doesNotMatch(a, /[?&=@]|token|key=/i);
});

test("path records get lweb:// addresses; the map page fragment decodes them", () => {
  const rec = bin(V.codec.records.meshcore_3hop.hex), a = X.pathAddress(rec), r = X.parseMapAddress(a);
  assert.equal(r.kind, "path"); assert.equal(hex(r.bytes), V.codec.records.meshcore_3hop.hex);
  const f = X.parseMapFragment(X.mapFragment(r)); assert.equal(hex(f.bytes), hex(rec));
  assert.throws(() => X.parseMapAddress("lweb://8e59da20/p/AAAA"));                    // not a valid record
});

function demoGraph() {
  const graph = buildGraph(snap, NOW), resolver = I.makeResolver(graph.nodes.values()), rx = new I.ObservedGraph(resolver);
  const L = new PathListener({ codexTable, self: Uint8Array.of(1, 2, 3, 4), onrecord: r => r.record && rx.add({ record: r.record, kind: r.kind, carrier: r.carrier, when: NOW }) });
  L.mc.channelHash = V.meshcore.lweb_channel_hash;
  L.feed("meshcore", bin(V.meshcore.pushes.rx_advert.frame), NOW);
  L.feed("meshcore", bin(V.meshcore.pushes.rx_grp.frame), NOW);
  L.feed("meshcore", bin(V.meshcore.pushes.channel_data.frame), NOW);
  for (const k of ["relayed_1hop", "traceroute_response", "lweb_private"]) L.feed("meshtastic", bin(V.meshtastic.fromradio[k]), NOW);
  const extra = rx.edgeList().map(e => ({ ...e, state: edgeState(e, NOW) }));
  graph.edges = graph.edges.concat(extra);
  return { graph, rx };
}

test("PathListener.feed: the same receive path the radios use yields records and observed edges", () => {
  const { rx } = demoGraph();
  const kinds = rx.packets.map(p => p.kind).sort();
  assert.deepEqual(kinds, ["mc-advert", "mc-grp_data", "mc-lweb", "mt-lweb", "mt-packet", "mt-traceroute", "mt-traceroute", "mt-traceroute-packet"].sort());
  const keys = rx.edgeList().map(e => e.a + "|" + e.b);
  for (const k of ["mc:1f98cc82f499ca0d|mc:da5cc0717d70ce3c", "mc:06c645347f361e12|mc:46f3e549c8e88f63", "mt:1028937881|mt:1080879680"]) assert.ok(keys.includes(k), k);
  const lw = rx.packets.find(p => p.kind === "mt-lweb");
  assert.deepEqual(lw.record.hops.map(h => h.carrier), ["canoe", "meshcore", "meshcore", "meshcore", "canoe", "meshtastic", "canoe"]);
  assert.ok(rx.edgeList().every(e => e.grade === "observed"));
});

test("GeoJSON export: nodes, observed + estimated edges, path records; personal devices unnamed ~1 km; no Find My ids", () => {
  const { graph, rx } = demoGraph();
  const gj = X.toGeoJSON({ graph, packets: rx.packets, spaces });
  assert.equal(gj.type, "FeatureCollection"); assert.equal(gj.lweb.schema, X.GEOJSON_SCHEMA);
  const by = k => gj.features.filter(f => f.properties.lweb_kind === k);
  assert.equal(by("node").length, graph.nodes.size);
  assert.ok(by("observed-edge").length >= 5); assert.ok(by("estimated-edge").length > 1000);
  assert.equal(by("path-record").length, rx.packets.length);
  for (const f of by("node")) if (!f.properties.infra) {
    assert.equal(f.properties.name, null);
    for (const c of f.geometry.coordinates) assert.equal(Math.round(c * 100) / 100, c);
  }
  const text = JSON.stringify(gj.features);
  assert.ok(!/find.?my|airtag|offline.?finding|"irk"|"mac"/i.test(text), "no Find My style identifiers in features");
  // the traceroute requester (an unlisted personal node num) leaves only as a gap
  const tr = by("path-record").find(f => f.properties.kind === "mt-traceroute");
  assert.ok(!text.includes((0x11223344).toString(16)));
  assert.ok(tr.properties.hops.some(h => h.carrier === "gap"));
  assert.equal(by("observed-edge")[0].geometry.type, "LineString");
});

test("import: our GeoJSON and path-record files come back as reported evidence; junk is refused", () => {
  const { graph, rx } = demoGraph();
  const gj = X.toGeoJSON({ graph, packets: rx.packets, spaces });
  const d = X.importData(JSON.stringify(gj), { knownIds: new Set(graph.nodes.keys()) });
  assert.equal(d.format, X.GEOJSON_SCHEMA); assert.equal(d.records.length, rx.packets.length);
  assert.ok(d.edges.some(e => e.kind === "imported-observed"));
  const rf = X.importData(X.recordsFile(rx.packets)); assert.equal(rf.records.length, rx.packets.length);
  const raw = X.importData(bin(V.codec.records.meshtastic_gap.hex)); assert.equal(raw.records[0].record.hops.length, 4);
  assert.throws(() => X.importData("not json"), /ERR_IMPORT_FORMAT/);
  assert.equal(X.importData({ type: "FeatureCollection", features: [{ type: "Feature", properties: { lweb_kind: "path-record", record: "zz" } }] }).skipped, 1);
  const foreign = X.importData({ type: "FeatureCollection", features: [{ type: "Feature", geometry: { type: "LineString", coordinates: [[0, 0], [1, 1]] }, properties: { a: "mc:ffff", b: "mc:eeee" } }] }, { knownIds: new Set(graph.nodes.keys()) });
  assert.equal(foreign.edges.length, 0); assert.equal(foreign.skipped, 1);
});

test("page + Canoe wiring: Paths tab, receive-only listener, Go bar map routes, no new endpoints", () => {
  const page = read("../socal/index.html"), shell = read("../index.html"), go = read("../lweb-canoe.js"), listen = read("../radio/path-listen.js");
  for (const id of ["pane-paths", "pktlist", "pathview", "exportgeo", "exportrec", "importfile", "listenstate"]) assert.match(page, new RegExp(`id="${id}"`));
  assert.match(page, /data-tab="paths"/);
  assert.doesNotMatch(page + listen, /0\.0\.0\.0|stun:|turn:|webhook|ngrok|trycloudflare/i);
  assert.doesNotMatch(listen, /setChannel\(|sendChannelData\(|encodeToRadioPacket\(/);   // never writes channels or transmits
  assert.match(listen, /a\.send = \(\) => \{\}/);
  assert.match(go, /parseMapAddress/); assert.match(shell, /@socal/); assert.match(shell, /id="map-tile"/);
  const sw = read("../sw.js"); for (const f of ["./socal/interop.js", "./radio/path-record.js", "./radio/path-ingest.js", "./radio/path-listen.js"]) assert.ok(sw.includes(f), f);
  // no fetch to anything new: the page's network calls are the ones v2 already had
  const urls = [...page.matchAll(/https?:\/\/[^\s"'`)]+/g)].map(m => m[0]);
  assert.deepEqual([...new Set(urls)].sort(), ["https://raw.githubusercontent.com/abbotkinney/hark-lweb/topology-v2-data/socal-topology.json"]);
});
