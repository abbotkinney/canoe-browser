import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { buildTopology, findPath } from "../socal/vendor/topology-core.js";

const read = path => fs.readFileSync(new URL(path, import.meta.url), "utf8");
const page = read("../socal/index.html");
const shell = read("../index.html");
const manifest = JSON.parse(read("../manifest.webmanifest"));
const worker = read("../sw.js");
const data = JSON.parse(read("../socal/socal-topology.json"));
const outline = JSON.parse(read("../socal/vendor/ca-outline.json"));

test("SoCal map is a self-contained mobile-first page", () => {
  assert.match(page, /maximum-scale=1/);
  assert.match(shell, /id="dock"/);
  assert.match(shell, /Open offline-first SoCal map/);
  assert.equal(manifest.icons.length, 2);
  assert.match(page, /viewport-fit=cover/);
  assert.match(page, /touch-action:none/);
  assert.match(page, /buildGraph, findRoute/);
  assert.match(page, /pointerdown/);
  assert.match(page, /pointermove/);
  assert.match(page, /drag.moved = true/);
  assert.match(page, /Pinch or/);
  assert.match(page, /min-height:44px/);
  assert.doesNotMatch(page, /leaflet|basemaps\.cartocdn|openstreetmap|tile\.openstreetmap/i);
});

test("map opens from the stored snapshot, shows its age, and refresh is optional", () => {
  assert.match(page, /fetch\("\.\/socal-topology\.json"\)/);
  assert.match(page, /fetch\("\.\/vendor\/ca-outline\.json"\)/);
  assert.match(page, /SNAPSHOT · not live/);
  assert.match(page, /"Snapshot " \+ age\.text/);
  assert.match(page, /The stored snapshot stays/);
  assert.match(page, /raw\.githubusercontent\.com\/abbotkinney\/hark-lweb\/topology-v2-data\/socal-topology\.json/);
  assert.doesNotMatch(page, /[?&](token|access_token|key)=/i);
  assert.equal(data.schema, "lweb.topology.snapshot/2");
  assert.ok(data.nodes.length > 0 && data.edges.length > 0);
  assert.equal(outline.type, "Feature");
});

test("service worker caches the map, data, protocol vectors and outline before network use", () => {
  for (const asset of ["./socal/index.html","./socal/socal-topology.json","./socal/topology-v2.js","./socal/vendor/ca-outline.json","./socal/vendor/vectors.json","./socal/vendor/rp13_state_engine.js","./socal/vendor/topology-core.js","./icon-192.png","./icon-512.png"]) {
    assert.ok(worker.includes(asset), "missing offline asset: " + asset);
  }
  assert.match(worker, /canoe-shell-v1\.11\.0/);
  assert.match(worker, /if\(!refresh\)\{const cached=await caches\.match/);
  assert.match(worker, /searchParams\.has\('refresh'\)/);
});

test("canonical topology preserves directed APRS observations and undirected inferred links", () => {
  const now = Date.now();
  const nodes = [{id:"ap:station"},{id:"ap:igate"},{id:"mt:a"},{id:"mt:b"}];
  const graph = buildTopology({nodes,links:[
    {a:"ap:station",b:"ap:igate",kind:"observed",evidence:"reported",seen:Math.floor(now/1000),directed:true},
    {a:"mt:a",b:"mt:b",kind:"inferred",evidence:"inferred",radio_assumed:false,seen:Math.floor(now/1000)}
  ]},now);
  assert.deepEqual(findPath(graph,"ap:station","ap:igate")?.nodes,["ap:station","ap:igate"]);
  assert.equal(findPath(graph,"ap:igate","ap:station"),null);
  assert.deepEqual(findPath(graph,"mt:b","mt:a")?.nodes,["mt:b","mt:a"]);
});
