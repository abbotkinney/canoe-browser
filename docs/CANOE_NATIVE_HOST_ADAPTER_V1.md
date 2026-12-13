# Canoe Native Host Adapter v1

## Status

The first concrete host adapter is implemented in the Android proof app. The contract remains platform-neutral: future Canoe OS, desktop, or other native hosts implement the same operations without changing the Canoe resource model.

## Trust boundary

The Android bridge is exposed to JavaScript only while the app-owned `https://venice.local/` home screen is loaded. It is removed before the WebView navigates to any HTTP(S) destination or opens a saved offline archive. The home page contains no third-party frames or scripts. Do not attach this bridge to arbitrary Internet pages.

Every capability has a separate in-app approval dialog. Grants are in-memory for the current BrowserActivity session and are not silently persisted.

## Implemented capabilities

| Capability | Operations | Native implementation |
|---|---|---|
| `network.discovery` | `start`, `stop`, `list` | Android `NsdManager` through `LocalServiceDiscovery`, restricted to advertised `_http._tcp.` and `_https._tcp.` |
| `transport.udp` | `start`, `stop`, `peers` | Existing `CanoeTransportService`, `LanDiscovery`, and `PeerDirectory` |
| `device.identity` | `read` | Existing locally persisted Canoe node ID |

UDP V1 is open plaintext. Peer IDs and beacons are not authenticated identities. The bridge reports that limitation in the identity result and in the approval prompt.

## Not yet implemented

- `transport.lora`: no radio driver is registered by this adapter yet. It is intentionally not advertised as an available capability.
- `device.usb` / `device.serial`: no generic USB/serial driver is registered yet.
- Generic arbitrary UDP datagram send/receive: current UDP operation exposes Canoe's existing node and peer discovery lifecycle, not an unrestricted packet injection endpoint.
- The bridge is an app-internal WebView adapter; it is not exposed to the hosted stateless website.

## JavaScript bridge shape

The app-owned home page receives `window.CanoeNative`:

- `getInfo() -> JSON string`
- `listCapabilities() -> JSON array string`
- `requestCapability(name, callbackId)`
- `invoke(capability, operation, payloadJson, callbackId)`

Asynchronous calls resolve through `window.CanoeRuntimeHost._resolve(callbackId, result)`. The home page maps this to the shared `window.CANOE_HOST_RUNTIME` contract and `window.CanoeRuntime` facade.

Results use `{ "ok": true, "data": ... }` or `{ "ok": false, "error": "..." }`. Callback identifiers are restricted, payloads are capped at 4 KiB, and operation names are allow-listed. No arbitrary method dispatch or downloaded code execution is provided.

## Adding another host or transport

Implement the same four conceptual methods:

1. `getInfo`
2. `listCapabilities`
3. `requestCapability`
4. `invoke`

A LoRa driver should register only when a real local driver is installed and report its transport, device, and supported operations. Keep radio packet encoding in a separate adapter module; do not alter the 13-byte VCF wire format just to add a device. The host owns permissions, adapter lifecycle, bounds, and revocation. The UI and resource language remain transport-independent.

## Validation boundary

Repository CI can compile and run unit tests. It cannot prove discovery on a physical Wi-Fi network or communication with a connected LoRa board. Those remain field-validation steps after the implementation is complete.
