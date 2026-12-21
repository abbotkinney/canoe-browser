import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { checkVectors, checkAdmission } from "../socal/rp13-gate.js";
const vectors = JSON.parse(fs.readFileSync(new URL("../socal/vendor/vectors.json", import.meta.url), "utf8"));
const data = JSON.parse(fs.readFileSync(new URL("../socal/socal-topology.json", import.meta.url), "utf8"));

test("every RP13 golden vector decodes exactly", () => {
  const r = checkVectors(vectors); assert.ok(r.length >= 12); assert.deepEqual(r.filter(x => !x.ok), []);
});
test("admission behaves as the RFC requires", () => {
  assert.deepEqual(checkAdmission().filter(x => !x.ok), []);
});
test("a corrupted vector fails the gate", () => {
  const bad = structuredClone(vectors); bad.vectors[0].hex = "02" + bad.vectors[0].hex.slice(2);
  assert.ok(checkVectors(bad).some(x => !x.ok));
});
test("SoCal snapshot stays receive-only, in the region, private, and honestly graded", () => {
  assert.equal(data.schema, "lweb.topology.snapshot/2");
  assert.equal(data.receive_only, true);
  const ids = new Set(data.nodes.map(n => n.id));
  const nodeKeys = ["id","net","infra","name","kind","lat","lon","precision_km","radio","radio_assumed","seen","sources"].sort();
  for (const n of data.nodes) {
    assert.deepEqual(Object.keys(n).sort(), nodeKeys);
    assert.ok(n.lat >= 32.5 && n.lat <= 35.8 && n.lon >= -121 && n.lon <= -114.1);
    if (!n.infra) {
      assert.match(n.id, /^p:[0-9a-f]{12}$/); assert.equal(n.name, null); assert.equal(n.precision_km, 1);
      assert.equal(Math.round(n.lat * 100) / 100, n.lat); assert.equal(Math.round(n.lon * 100) / 100, n.lon);
    }
  }
  for (const e of data.edges) {
    assert.ok(ids.has(e.a) && ids.has(e.b));
    assert.ok(["reported", "plausible", "inferred"].includes(e.grade), e.grade);   // never observed/overlay in a public snapshot
  }
  assert.doesNotMatch(JSON.stringify(data.nodes.map(({name, ...n}) => n)), /find ?my|airtag|offline.?finding/i);   // names may be place names (e.g. Apple Valley)
  for (const n of data.nodes) assert.ok(!Object.keys(n).some(k => /find|apple|airtag/i.test(k)));
  for (const s of Object.values(data.sources)) assert.ok("status" in s && "fetched_at" in s);
});
