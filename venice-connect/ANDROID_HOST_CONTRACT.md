# Canoe Android host contract

The portal runs in a browser-compatible environment. It cannot independently scan Wi-Fi, associate with access points, install Passpoint subscriptions, or read Android's saved credentials.

A future Canoe Android shell may expose a narrow JavaScript bridge:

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

Capability names are explicit and versionable. Initial name: `passpoint.provision`.

## Android implementation requirements

- Implement in Canoe's native Android host, not in web JavaScript.
- Use Android's supported Wi-Fi / Passpoint APIs and OS-managed credential storage.
- Request only permissions required by the supported Android version.
- Keep profile installation user-mediated and provider-authorized.
- Never expose EAP passwords, private keys, or credential objects to the WebView.
- Return a bounded status result; do not return raw credentials or full profile secrets.
- If a capability is absent, return `unavailable` rather than pretending to connect.

This repository currently has no Android Gradle project or native shell. The bridge contract and browser-side adapter are implemented; the native implementation remains a separate host integration.
