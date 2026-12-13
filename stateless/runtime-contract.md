# Canoe Runtime Contract v1.0

## Purpose

Keep the Canoe resource navigator portable across a browser shell, a future Canoe OS, and external hardware adapters. The browser is a limited client, not the authority that grants itself privileges.

## Interface

A trusted host may install `window.CANOE_HOST_RUNTIME` **before** `runtime.js` loads. It must implement:

- `getInfo() -> { name, version, trust }`
- `listCapabilities() -> string[]`
- `requestCapability(name) -> Promise<boolean>`
- `invoke(capability, operation, payload) -> Promise<JSON value>`

The shell exposes a read-only `window.CanoeRuntime` facade with the same methods and `contractVersion`. If no valid host is present, the browser fallback advertises only `network.http` and `storage.local`; privileged calls fail closed.

## Capability names

Initial vocabulary (implementations may add names without changing the envelope):

- `network.http` — ordinary browser-origin HTTP(S) navigation/fetch.
- `storage.local` — browser-profile local storage.
- `network.discovery` — local service discovery performed by a trusted host.
- `transport.udp` — datagram transport through a trusted adapter.
- `transport.lora` — LoRa radio transport through a trusted adapter.
- `device.identity` — host-managed device identity.
- `device.usb`, `device.serial`, `device.bluetooth` — explicitly mediated hardware interfaces.
- `filesystem.private` — host-mediated private filesystem access.

## Security and trust

1. A website cannot add capabilities by editing its own JavaScript or a patch manifest.
2. Only trusted host/OS code may install the host object. The host owns user consent, policy, identity, and revocation.
3. Every operation is checked against the host's advertised capability set; adapters must also enforce authorization at the operation boundary.
4. Never evaluate arbitrary code from a patch, remote page, mesh peer, or resource record.
5. Browser fallback is deliberately unprivileged. Browser APIs such as WebUSB/Web Serial remain subject to browser support, secure-context requirements, and user permission.
6. Transport adapters must not silently bridge general internet traffic over LoRa. They expose explicit application-level messages and resource transfer policies.

## Example host stub

This is an interface illustration, not a working hardware driver:

```js
window.CANOE_HOST_RUNTIME = {
  getInfo: async () => ({name: 'Canoe OS', version: '0.1.0', trust: 'local-host'}),
  listCapabilities: async () => ['network.discovery'],
  requestCapability: async name => name === 'network.discovery' && confirm('Allow discovery?'),
  invoke: async (capability, operation, payload) => {
    if (capability !== 'network.discovery') throw new Error('Denied');
    // Dispatch only to a locally installed, policy-checked adapter.
    throw new Error('Adapter operation not installed: ' + operation);
  }
};
```

## Compatibility

The interface is additive. New capabilities and operations should be deterministic, documented, and independently permissioned. Do not change existing capability meaning silently; introduce a new name/version when semantics change.
