# Chirp Bridge UDP adapter for Canoe Stateless

The browser-side adapter in `chirp-bridge-udp-adapter.js` connects Canoe's
existing `AdapterHub` to the authenticated HTTP boundary in Chirp Bridge.

Example:

```js
import {createBrowserLWebNode} from "./browser-host.js";
import {createChirpBridgeUdpAdapter} from "./chirp-bridge-udp-adapter.js";

const bridge = createChirpBridgeUdpAdapter({
  apiBase: "", // same-origin Chirp Bridge daemon
  deviceToken: provisionedDeviceToken
});

const host = await createBrowserLWebNode({
  pinnedFingerprint,
  activeTableHash,
  activeDictCrc32,
  registry,
  anchorIds,
  capabilities: ["telemetry.read"],
  adapters: [bridge]
});

await host.adapterHub.start({
  onFrame: item => renderReceivedFrame(item)
});

// On shutdown:
await host.adapterHub.close();
host.close();
```

The device token is a Chirp Bridge device credential, not a RP13E key. Keep it
in host-provided secret storage and never embed it in a public static bundle.
The daemon keeps the RTT-Ping Site Agent token server-side.

The adapter sends only 13-byte RP13 or 19-byte RP13E application frames. The
daemon maps each HTTP request to one raw UDP datagram, limited to 1200 bytes.
The UDP peer is configured on the daemon with `CHIRP_UDP_PEER`; the browser
cannot select arbitrary destinations.

This is an application transport, not RF modulation. Ghost-SDR's separate
software-only UDP echo can receive the datagram, run it through the synthetic
GCS1/SF10 encode/decode path, and return the exact original frame. That echo is
for local integration tests only. It does not create a real radio link.

UDP is not cryptographically authenticated. Restrict it to loopback or a
trusted peer/network. No radio transmit or privileged capability is granted.
