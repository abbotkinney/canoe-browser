import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { checkVectors, checkAdmission } from "../socal/rp13-gate.js";
const vectors = JSON.parse(fs.readFileSync(new URL("../socal/vendor/vectors.json", import.meta.url), "utf8"));
const data = JSON.parse(fs.readFileSync(new URL("../socal/socal.json", import.meta.url), "utf8"));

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
test("SoCal data stays third-party, in the region, and honestly graded", () => {
  const ids = new Set(data.nodes.map(n => n.id));
  for (const n of data.nodes) {
    assert.equal(n.third_party, true);
    assert.ok(n.lat >= 32.5 && n.lat <= 35.8 && n.lon >= -121 && n.lon <= -114.1);
    assert.notEqual(n.evidence, "authorized");
  }
  for (const l of data.links) {
    assert.ok(ids.has(l.a) && ids.has(l.b));
    assert.ok(["reported", "imported", "inferred"].includes(l.evidence));
  }
});
