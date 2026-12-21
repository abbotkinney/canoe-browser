import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { buildGraph } from "../socal/topology-v2.js";
import { cluster, clusterTotals, nearResources, pinnedResources, searchPlaces, labelsFor, encodeView, decodeView, selectZoomKm, gradesAt, hourAgo, distanceKm, linkIndex, bestLink, DEFAULT_VIEW } from "../socal/topology-ux.js";

const read = p => fs.readFileSync(new URL(p, import.meta.url), "utf8");
const data = JSON.parse(read("../socal/socal-topology.json"));
const places = JSON.parse(read("../socal/vendor/socal-places.json"));
const basemap = JSON.parse(read("../socal/vendor/socal-basemap.json"));
const g = buildGraph(data, data.built_ts * 1000);

test("clustering keeps every node exactly once and counts by type", () => {
  const pts = [...g.nodes.values()].map(n => ({id: n.id, net: n.net, x: (n.lon + 121) * 60, y: (36 - n.lat) * 60, w: n.infra ? 1 : 0}));
  const c = cluster(pts, 46), t = clusterTotals(c);
  assert.equal(t.total, g.nodes.size);
  assert.equal(new Set(c.flatMap(x => x.ids)).size, g.nodes.size);
  const per = {}; for (const n of g.nodes.values()) per[n.net] = (per[n.net] || 0) + 1;
  assert.deepEqual(t.byNet, per);
  assert.ok(c.length < g.nodes.size / 3);
  assert.ok(cluster(pts, 4).length > c.length);                       // smaller radius (zoomed in) splits bubbles
});

test("near list: infrastructure only, sorted by distance, NOAA and APRS pinned", () => {
  const venice = {lat: 33.988, lon: -118.465};
  const rows = nearResources(g, venice, {limit: 40});
  assert.ok(rows.length === 40 && rows.every(r => g.nodes.get(r.id).infra));
  for (let i = 1; i < rows.length; i++) assert.ok(rows[i - 1].km <= rows[i].km);
  const pins = pinnedResources(g, venice);
  assert.deepEqual(pins.map(p => p.net), ["nwr", "aprs"]);
  assert.ok(rows.every(r => /mi$/.test(r.dist) && r.seen));
  const idx = linkIndex(g), e = g.edges.find(x => x.state.grade === "reported");
  assert.equal(bestLink(idx, e.a).grade === "reported" || bestLink(idx, e.a).grade === "observed", true);
});

test("offline search: ZIPs, places, neighbourhoods and aliases; nothing else", () => {
  assert.match(searchPlaces(places, "90291")[0].label, /^90291 · Venice/);
  assert.equal(searchPlaces(places, "santa mon")[0].name, "Santa Monica");
  assert.equal(searchPlaces(places, "venice")[0].name, "Venice");
  assert.equal(searchPlaces(places, "DTLA")[0].name, "Downtown LA");
  assert.deepEqual(searchPlaces(places, ""), []);
  assert.ok(places.zips.length > 500 && places.places.length > 400);
  assert.ok(basemap.land.length > 0 && basemap.roads.some(r => r.ref === "I-405"));
});

test("labels are tiered by zoom", () => {
  const far = labelsFor(places, 640).map(p => p[0]), metro = labelsFor(places, 60).map(p => p[0]);
  assert.ok(far.includes("Los Angeles") && far.includes("San Diego") && !far.includes("Venice"));
  assert.ok(metro.includes("Venice") && metro.includes("Santa Monica") && metro.includes("Downtown LA") && !metro.includes("Los Angeles"));
});

test("saved view is rounded to ~1 km and validated; tap zoom is capped", () => {
  const s = encodeView({lat: 33.98812, lon: -118.46533, km: 7.93});
  assert.equal(s, JSON.stringify({lat: 33.99, lon: -118.47, km: 7.9}));
  assert.deepEqual(decodeView(s), {lat: 33.99, lon: -118.47, km: 7.9});
  assert.equal(decodeView("{\"lat\":51.5,\"lon\":0,\"km\":5}"), null);
  assert.equal(decodeView("nope"), null);
  assert.equal(selectZoomKm(60), 30); assert.equal(selectZoomKm(9), 6); assert.equal(selectZoomKm(4), 4);
  assert.ok(DEFAULT_VIEW.km >= 30 && DEFAULT_VIEW.km <= 90);
  assert.deepEqual([...gradesAt(60)].sort(), ["observed", "overlay", "reported"]);
  assert.ok(gradesAt(5).has("inferred"));
});

test("hour-rounded last seen and distance", () => {
  const now = Date.UTC(2026, 11, 21, 12);
  assert.equal(hourAgo(now / 1000 - 600, now), "within the hour");
  assert.equal(hourAgo(now / 1000 - 3 * 3600 - 1000, now), "~3 h ago");
  assert.equal(hourAgo(now / 1000 - 5 * 86400, now), "~5 days ago");
  assert.ok(Math.abs(distanceKm({lat: 34, lon: -118}, {lat: 35, lon: -118}) - 111.2) < .3);
});

test("page wiring: locate only on tap, fix kept in memory, no geocoder or tile hosts", () => {
  const page = read("../socal/index.html");
  assert.match(page, /\$\("locate"\)\.onclick/);
  assert.equal((page.match(/getCurrentPosition/g) || []).length, 1);
  assert.doesNotMatch(page, /watchPosition/);
  assert.match(page, /\{save: false\}\);   \/\/ the fix never reaches storage/);
  assert.doesNotMatch(page, /nominatim|geocod(e|ing)\.|googleapis|mapbox|tile\.|\{z\}\/\{x\}/i);
  assert.doesNotMatch(page, /sessionStorage|indexedDB/);
  const sw = read("../sw.js");
  for (const a of ["./socal/topology-ux.js", "./socal/vendor/socal-basemap.json", "./socal/vendor/socal-places.json"]) assert.ok(sw.includes(a), a);
});

test("L-Web spaces: the named pages are listed, commit-pinned raw.githack URLs, no coordinates", () => {
  const sp = JSON.parse(read("../socal/vendor/lweb-spaces.json"));
  assert.equal(sp.schema, "canoe.lweb.spaces/1");
  const want = [["canoe-browser", "feature/canoe-vm-serial", "stateless/vm/index.html"], ["canoe-browser", "ghost-stateless", "ghost/index.html"],
    ["canoe-browser", "ghost-stateless", "stateless/ghost.html"], ["canoe-browser", "rectifier", "stateless/rectifier/index.html"],
    ["hark-lweb", "lweb-v3-hhvm", "web/harmony/index.html"], ["hark-lweb", "harmony-vm-pages", "web/vm/index.html"],
    ["hark-lweb", "game-daemon-cartridge", "game/daemon-cartridge.html"], ["hark-lweb", "sigils-games", "web/sigils/index.html"],
    ["hark-lweb", "vm-track-b-nixos", "stateless/index.html"]];
  for (const [r, b, p] of want) assert.ok(sp.spaces.some(s => s.repo === "abbotkinney/" + r && s.branch === b && s.path === p), r + " " + b + " " + p);
  for (const s of sp.spaces) {
    assert.match(s.commit, /^[0-9a-f]{40}$/);
    assert.equal(s.url, `https://raw.githack.com/${s.repo}/${s.commit}/${s.path}`);
    assert.ok(!("lat" in s) && !("lon" in s));
  }
  assert.equal(new Set(sp.spaces.map(s => s.url)).size, sp.spaces.length);
  assert.ok(read("../sw.js").includes("./socal/vendor/lweb-spaces.json"));
});
