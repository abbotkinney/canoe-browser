# Canoe LWeb node runtime boundary

Canoe Stateless is the first LWeb product and a local resource node. `LWebNodeRuntime` binds a verified host identity to a private local registry view; the browser shell, local resolver, host identity, resource publication authority, and physical transports remain separate layers.

## Host-provided identity

Implement `DeviceIdentityProvider` with a trusted host object exposing `descriptor()` and `sign(message)`. Key generation and custody remain in the host (OS keystore, TPM, secure element, or explicitly provisioned fail-closed store). The browser runtime never creates or replaces a key. Startup fails on unreadable/locked host identity, a public-key fingerprint mismatch, an expired identity, an invalid gateway ID, or a missing active cartridge binding.

- Ed25519 public keys are exactly 32 bytes; host signatures are exactly 64 bytes.
- The host supplies a uint32 gateway ID and monotonic uint32 key epoch. The gateway ID is added to a private runtime registry view for this node only; the shared cartridge fixture remains unchanged.
- Gateway IDs are checked against the active cartridge's anchor IDs; they are never derived from or aliased to anchor indexes.
- The descriptor must bind the active `(table_hash, dict_crc32)` pair.
- `can_relay` is explicit; no relay authority is inferred from identity.
- This layer does not generate keys or silently recover a missing key. Key rotation/revocation requires a new host-provisioned descriptor and a changed epoch/pin policy. A persistent host-provided epoch store is mandatory; epochs cannot roll back, and a key cannot change without advancing the epoch. The included `MemoryEpochStore` is test-only.

The configured pin is the full lowercase SHA-256 fingerprint of the 32-byte Ed25519 public key. `LWebNodeRuntime.resolve()` resolves offline against a private registry view that adds only the node’s provisioned gateway ID; it does not mutate the shared cartridge or make other unknown gateways valid. The example gateway ID 4097 is test data, not a reserved assignment.

## Capability-scoped publication

Capabilities are default-deny. `telemetry.read` and `resource.publish` are separate grants; `bridge.forward`, `radio.reconfigure`, `keys.rotate`, and `sos.transmit` remain privileged scopes and require host authorization outside this browser runtime.

A publication is accepted only when:
- The publisher has `resource.publish`.
- Its URI resolves locally against the verified registry and active table.
- Its dictionary CRC and gateway/key epoch match the provisioned host identity.
- Its expiry is in the future and its sequence is strictly increasing per gateway/key epoch. A persistent host-provided replay store is mandatory; the included `MemorySequenceStore` is test-only and loses state on restart.
- Its provenance is explicitly `measurement` or `analysis`.
- Any attached RP13E envelope is exactly 19 bytes; it is carried unchanged and is not re-authenticated here.

Publication signatures are host Ed25519 signatures over a domain-separated canonical record. This signature is separate from the 19-byte RP13E envelope and is not inserted into RP13/RP13E frames. The host is responsible for signing and for secure key custody.

## Pluggable transport adapters

`AdapterHub` accepts injected adapters implementing `adapter_id`, `max_frame_bytes`, `send(frame, peerGatewayId)`, and `close()`. A host adapter may additionally expose async receive/discovery iterators; `AdapterHub.start()` consumes both, validates peer announcement shape/expiry, and forwards callbacks. Adapter `close()` must terminate its iterators. This layer:
- accepts only opaque 13-byte RP13 or 19-byte RP13E application frames;
- never parses URI paths, changes frame headers, or rewrites payload bytes;
- deduplicates identical frames across adapters for 60 seconds;
- uses a bounded drop-oldest receive queue;
- preserves adapter ID, receive timestamp, RSSI, and SNR as link metadata;
- reports application bytes separately from adapter overhead, PHY overhead, ACK bytes, retry counts, and airtime through `snapshotCounters()`; adapters return per-send overhead accounting and supply receive-side accounting metadata.

Physical adapter responsibilities remain outside Canoe's browser bundle: UDP loopback, LoRa duty-cycle/airtime, BLE/USB framing and reconnect, and 5G/WebSocket store-and-forward. Adapter headers, PHY overhead, ACKs, retries, and airtime must be accounted separately from the 13/19-byte application frame.

## Offline and fail-closed behavior

The resolver remains local-only. Discovery and transports do not participate in URI resolution. A missing host bridge means browser-only unprivileged mode; it does not create an ephemeral identity or silently enable publication, forwarding, or radio operations.
\n\n## Current implementation boundary\n\nThe browser bundle now includes an explicit WebCrypto Ed25519 + IndexedDB host adapter in `browser-host.js`. It provisions only on an explicit `provisionBrowserIdentity()` call, stores a non-extractable private `CryptoKey` in IndexedDB, returns the public descriptor, and signs through WebCrypto. `createBrowserLWebNode()` binds that provider to `LWebNodeRuntime`, `ResourcePublisher`, and persistent IndexedDB epoch/sequence stores. Epoch advancement and publication sequence claims use atomic read-write transactions. Missing/corrupt identity, a changed public-key pin, or unavailable WebCrypto/IndexedDB fails closed; the adapter never silently replaces an identity.\n\n**Security boundary:** this is persistent browser-origin storage, not Android Keystore, TPM, Secure Enclave, or hardware-backed custody. Non-extractable WebCrypto keys prevent ordinary export through the WebCrypto API but do not make the browser profile a hardware root of trust. Clearing site data destroys the identity; recovery requires an intentional restore/re-provisioning process, not automatic key generation. The native OS-keystore adapter remains a separate host integration. Physical UDP/LoRa/BLE/USB/5G adapters are also not shipped by this browser adapter.\n