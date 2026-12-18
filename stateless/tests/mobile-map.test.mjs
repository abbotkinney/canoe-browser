import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";

const read = path => fs.readFileSync(new URL(path, import.meta.url), "utf8");
const page = read("../socal/index.html");
const worker = read("../sw.js");
const data = JSON.parse(read("../socal/socal.json"));
const outline = JSON.parse(read("../socal/vendor/ca-outline.json"));

test("SoCal map is a self-contained mobile-first page", () => {
  assert.match(page, /maximum-scale=1/);
  assert.match(page, /viewport-fit=cover/);
  assert.match(page, /touch-action:none/);
  assert.match(page, /buildTopology, findPath/);
  assert.match(page, /findPath\(topology,a,b\)/);
  assert.match(page, /kind==="observed".*startsWith\("ap:"\)/);
  assert.match(page, /pointerdown/);
  assert.match(page, /pointermove/);
  assert.match(page, /Pinch to zoom/);
  assert.doesNotMatch(page, /leaflet|basemaps\.cartocdn|openstreetmap/i);
});

test("map opens from bundled data without waiting for network tiles", () => {
  assert.match(page, /fetch\("\.\/socal\.json"\)/);
  assert.match(page, /fetch\("\.\/vendor\/ca-outline\.json"\)/);
  assert.match(page, /Offline map ready/);
  assert.match(page, /protocol check unavailable/);
  assert.match(page, /Using offline snapshot/);
  assert.ok(data.nodes.length > 0 && data.links.length > 0);
  assert.equal(outline.type, "Feature");
});

test("service worker caches the map, data, protocol vectors and outline before network use", () => {
  for (const asset of ["./socal/index.html","./socal/socal.json","./socal/vendor/ca-outline.json","./socal/vendor/vectors.json","./socal/vendor/rp13_state_engine.js","./socal/vendor/topology-core.js"]) {
    assert.ok(worker.includes(asset), "missing offline asset: " + asset);
  }
  assert.match(worker, /canoe-shell-v1\.5\.1/);
  assert.match(worker, /if\(!refresh\)\{const cached=await caches\.match/);
  assert.match(worker, /searchParams\.has\('refresh'\)/);
});
