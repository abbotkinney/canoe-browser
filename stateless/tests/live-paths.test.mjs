// Live meshview paths (lweb.paths-live/1) as bundled with Canoe: the first real file the
// hark-lweb topology-live workflow committed to topology-live-data.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { LIVE_URL, LIVE_SCHEMA, parseLive, liveAge, drawableEdges, hopRows, recordMatches, pathTitle, STALE_AFTER_MS } from "../socal/live-paths.js";
const read = p => readFileSync(new URL(p, import.meta.url), "utf8");
const raw = JSON.parse(read("../socal/paths-live.json"));
const live = parseLive(raw);

test("bundled live file is the real meshview schema, receive-only, reported grade", () => {
  assert.equal(raw.schema, LIVE_SCHEMA); assert.equal(raw.receive_only, true); assert.equal(raw.grade, "reported");
  assert.equal(raw.source, "meshview.socalmesh.org");
  assert.ok(live.paths.length >= 50 && live.edges.length >= 100, `${live.paths.length} paths, ${live.edges.length} edges`);
  assert.equal(LIVE_URL, "https://raw.githubusercontent.com/abbotkinney/hark-lweb/topology-live-data/paths-live.json");
  assert.doesNotMatch(LIVE_URL, /token|key=|0\.0\.0\.0/);
});
test("paths are newest first, every hop has an id or is an unknown relay, SNR in dB range", () => {
  for (let i = 1; i < live.paths.length; i++) assert.ok(live.paths[i - 1].time >= live.paths[i].time);
  for (const p of live.paths) for (const h of p.hops) {
    assert.ok(h.known ? Number.isInteger(h.id) : h.id === null);
    if (h.snr != null) assert.ok(h.snr >= -32 && h.snr <= 31.75, String(h.snr));
  }
});
test("every path's lweb.path-record/1 bytes decode (radio/path-record.js) to the same hops and SNR", () => {
  for (const p of live.paths) assert.ok(recordMatches(p), p.id);
});
test("hop rows join names and published positions; unknown relays named as such", () => {
  const p = live.paths.find(x => x.hops.length >= 4 && x.complete) || live.paths[0];
  const rows = hopRows(live, p);
  assert.equal(rows.length, p.hops.length); assert.equal(rows[0].snrText, "origin");
  assert.ok(rows.some(r => r.lat != null));
  assert.match(pathTitle(p), / → /);
  const unk = live.paths.find(x => x.hops.some(h => !h.known));
  if (unk) assert.match(hopRows(live, unk).find(r => !r.known).name, /unknown relay/);
});
test("only edges with both ends placed are drawable", () => {
  const d = drawableEdges(live);
  assert.ok(d.length > 50); for (const e of d) assert.ok(e.A.lat != null && e.B.lat != null);
});
test("badge: live under 30 min, stale after, bundled labelled", () => {
  const t = live.checkedAt * 1000;
  assert.equal(liveAge(live, t + 4 * 60000).short, "Live · 4 min ago");
  assert.equal(liveAge(live, t + STALE_AFTER_MS + 60000).level, "stale");
  assert.match(liveAge(live, t, "bundled").short, /^Bundled/);
  assert.equal(liveAge(null).level, "none");
});
test("parseLive refuses other schemas and strips control characters", () => {
  assert.throws(() => parseLive({schema: "x"}));
  const d = parseLive({...raw, nodes: {"1": {name: "a\u0000b", lat: 34, lon: -118}}});
  assert.equal(d.nodes.get(1).name, "a b");
});
test("page: live layer wired (fetch + 5 min refresh + bundled fallback + header badge + legend)", () => {
  const page = read("../socal/index.html"), sw = read("../sw.js");
  assert.match(page, /from "\.\/live-paths\.js"/); assert.match(page, /setInterval\(loadLive, LIVE_REFRESH_MS\)/);
  assert.match(page, /id="lvpill"/); assert.match(page, /LIVE_LABEL/); assert.match(page, /fetch\(BUNDLED_URL\)/);
  assert.match(sw, /'\.\/socal\/live-paths\.js','\.\/socal\/paths-live\.json'/); assert.match(sw, /'\.\/radio\/mt-band\.js'/);
});
