import test from "node:test";
import assert from "node:assert/strict";
import { parseAtlasFeed, mergeObservations, validateFeedUrl } from "../atlas/atlas.js";

const record = overrides => ({
  schema: "venice-connect.observation/1",
  network_id: "operator.example:ap-1",
  source: "operator-feed",
  observed_at: "2026-12-12T00:00:00.000Z",
  expires_at: "2026-12-13T00:00:00.000Z",
  claim: "advertised",
  transport: "passpoint",
  ...overrides
});
const feed = observations => ({
  schema: "venice-connect.atlas/1",
  publisher: "test publisher",
  observations
});

test("accepts valid Atlas feed and preserves publisher", () => {
  const result = parseAtlasFeed(feed([record()]));
  assert.equal(result.ok, true);
  assert.equal(result.publisher, "test publisher");
  assert.equal(result.observations.length, 1);
});

test("rejects unsupported feed schema", () => {
  assert.equal(parseAtlasFeed({ schema: "other", observations: [] }).ok, false);
});

test("rejects malformed records but retains valid records", () => {
  const result = parseAtlasFeed(feed([record(), { network_id: "broken" }]));
  assert.equal(result.observations.length, 1);
  assert.equal(result.rejected.length, 1);
});

test("merge deduplicates identical evidence and preserves distinct sources", () => {
  const result = mergeObservations([record()], [record(), record({ source: "second-feed" })]);
  assert.equal(result.length, 2);
});

test("only HTTPS URLs without embedded credentials are accepted", () => {
  assert.equal(validateFeedUrl("https://provider.example/enroll").valid, true);
  assert.equal(validateFeedUrl("http://provider.example").valid, false);
  assert.equal(validateFeedUrl("https://user:pass@provider.example").valid, false);
});
