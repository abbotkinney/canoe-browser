import test from "node:test";
import assert from "node:assert/strict";
import { createAndroidAdapter } from "../adapters/android.js";
import { createPasspointAdapter } from "../adapters/passpoint.js";
import { createOpenRoamingAdapter } from "../adapters/openroaming.js";

test("Android adapter reports unavailable without native host", async () => {
  const adapter = createAndroidAdapter({});
  const result = await adapter.capabilities();
  assert.equal(result.available, false);
  assert.deepEqual(result.capabilities, []);
});

test("Passpoint requires explicit user action and HTTPS provider URL", async () => {
  const adapter = createPasspointAdapter(createAndroidAdapter({}));
  assert.equal((await adapter.beginEnrollment({ enrollmentUrl: "https://provider.example", userRequested: false })).outcome, "refuse");
  assert.equal((await adapter.beginEnrollment({ enrollmentUrl: "http://provider.example", userRequested: true })).outcome, "refuse");
});

test("Passpoint falls back to transparent provider handoff when native API is absent", async () => {
  const adapter = createPasspointAdapter(createAndroidAdapter({}));
  const result = await adapter.beginEnrollment({ enrollmentUrl: "https://provider.example/enroll", userRequested: true });
  assert.equal(result.outcome, "handoff");
  assert.equal(result.url, "https://provider.example/enroll");
  assert.match(result.message, /has not installed a profile/);
});

test("OpenRoaming is a user-authorized HTTPS handoff, not local authentication", () => {
  const adapter = createOpenRoamingAdapter();
  assert.equal(adapter.capabilities().localAuthentication, false);
  assert.equal(adapter.beginProvisioning({ portalUrl: "https://idp.example/join", userRequested: true }).outcome, "handoff");
  assert.equal(adapter.beginProvisioning({ portalUrl: "https://idp.example/join", userRequested: false }).outcome, "refuse");
});

import { ANDROID_INTERNET_PANEL_INTENT, createAndroidAdapter as createPhoneAdapter } from "../adapters/android.js";

test("Android browser requests the system Internet panel on explicit user action", async () => {
  let opened = "";
  const adapter = createPhoneAdapter({}, {
    navigator: { userAgent: "Mozilla/5.0 (Linux; Android 16) Chrome/140 Mobile" },
    location: { assign: value => { opened = value; } }
  });
  const result = await adapter.openWifiSettings();
  assert.equal(result.requested, true);
  assert.equal(result.method, "android-intent");
  assert.equal(opened, ANDROID_INTERNET_PANEL_INTENT);
});

test("non-Android browser receives manual Wi-Fi instructions without launching Android intent", async () => {
  const adapter = createPhoneAdapter({}, {
    navigator: { userAgent: "Mozilla/5.0 (X11; Linux x86_64)" },
    location: { assign() { throw new Error("must not launch Android intent"); } }
  });
  const result = await adapter.openWifiSettings();
  assert.equal(result.requested, false);
  assert.equal(result.method, "manual");
  assert.match(result.message, /Settings/);
});
