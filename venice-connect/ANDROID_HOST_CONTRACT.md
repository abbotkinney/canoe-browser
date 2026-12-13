# Canoe Android host contract

## What runs on the phone today

Venice Connect is now a mobile web app / installable PWA. On Android browsers, the Wi-Fi button makes a user-initiated request to open Android's system Internet panel. The panel lets the user choose Wi-Fi; Android remains in control of association and saved profiles. If the browser rejects the handoff, Canoe displays the manual Settings path.

The portal does not silently switch Wi-Fi, scan nearby networks, read saved passwords, or install a Passpoint profile.

## Native Canoe bridge (optional enhancement)

When Canoe's native Android shell is available, it may expose:

```js
globalThis.CanoeNative = {
  connectivity: {
    capabilities(): Promise<{ capabilities: string[] }>,
    openWifiSettings(): Promise<void>,
    passpoint: {
      provisionProfile(request: { enrollmentUrl: string }):
        Promise<{ outcome: "ok" | "handoff" | "refuse" | "unavailable" | "error", message?: string }>
    }
  }
};
```

The portal detects this bridge automatically and prefers it over browser intent handoff.

## Passpoint and AT&T

Passpoint is an industry standard, not a Canoe-created credential and not exclusive to AT&T. AT&T or another participating operator must authorize and provide the relevant profile or enrollment flow. Android stores and manages installed Wi-Fi profiles. Canoe can open a provider's HTTPS enrollment page, but it must not invent an AT&T profile, claim an AT&T subscription, or handle EAP passwords/private keys.

## Security requirements for a future native WebView host

- Expose the bridge only to Canoe-owned, trusted content; never keep it enabled while arbitrary web pages are loaded.
- Validate the top-level origin before enabling JavaScript bridge methods.
- Do not expose raw credentials, private keys, certificates, or unrestricted Android intents.
- Keep profile installation and operator consent visible to the user.
- Return `unavailable` if the device/API/provider does not support an operation.

The repository does not currently contain an Android Gradle host project. The Android browser/PWA handoff is implemented; wiring the optional native bridge into the installed Canoe Android app still requires that app's native source.
