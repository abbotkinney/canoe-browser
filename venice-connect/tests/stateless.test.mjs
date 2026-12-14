import test from "node:test";
import assert from "node:assert/strict";
import {
  OBSERVATION_SCHEMA, validateObservation, projectObservation,
  projectDirectory, validateCredentialReference, authorizeConnect
} from "../core/stateless.js";

const observation = overrides => ({
  schema: OBSERVATION_SCHEMA,
  network_id: "operator.example:venue-42",
  source: "test-feed",
  observed_at: "2026-12-12T10:00:00.000Z",
  expires_at: "2026-12-12T11:00:00.000Z",
  claim: "advertised",
  transport: "passpoint",
  ...overrides
});

test("valid observation is accepted", () => {
  assert.equal(validateObservation(observation()).valid, true);
});

test("expired evidence never projects as usable", () => {
  const result = projectObservation(observation({ claim: "internet_verified" }), "2026-12-12T12:00:00Z");
  assert.equal(result.state, "expired");
  assert.equal(result.usable, false);
});

test("advertised is not promoted to reachable or authenticated", () => {
  const result = projectObservation(observation(), "2026-12-12T10:30:00Z");
  assert.equal(result.state, "advertised");
  assert.equal(result.usable, false);
});

test("invalid expiry ordering is rejected", () => {
  assert.equal(validateObservation(observation({
    expires_at: "2026-12-12T09:00:00Z"
  })).valid, false);
});

test("directory is deterministic and preserves sources", () => {
  const result = projectDirectory([
    observation({ source: "z-feed" }),
    observation({ source: "a-feed" })
  ], "2026-12-12T10:30:00Z");
  assert.deepEqual(result.entries.map(x => x.source), ["a-feed", "z-feed"]);
});

test("opaque credential handle accepted, raw secret rejected", () => {
  assert.equal(validateCredentialReference({ provider: "os-keystore", handle: "keystore:item-123" }).valid, true);
  assert.equal(validateCredentialReference({ provider: "idp", handle: "idp:user-1", password: "not-allowed" }).valid, false);
});

test("connect requires explicit user action and verified operator", () => {
  assert.equal(authorizeConnect({ user_requested: false }).outcome, "refuse");
  assert.equal(authorizeConnect({
    user_requested: true, operator_verified: true, adapter_capable: true,
    terms_required: true, terms_accepted: true
  }).outcome, "ok");
});
