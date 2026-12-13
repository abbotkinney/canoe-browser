# Canoe — RP13E-native protocol integration

## Product decision

Canoe has one native protocol profile: **RP13E v2**. There is no user-facing RP13/RP13E selector, no plaintext fallback, and no automatic downgrade. Users should not need to understand protocol security modes to use the browser.

Transport is independent of protocol: LoRa, Wi-Fi, USB, and IP/WebSocket adapters carry the same RP13E messages. Changing transport must not silently change identity, authentication, replay protection, or authorization semantics.

## Security boundary

- The trusted gateway/runtime owns peer keys, authentication, replay state, anti-downgrade, and capability admission.
- Browser JavaScript presents connection identity, trust state, transport health, and authorized actions. It does not hold fleet-wide PSKs or decide its own privilege.
- Unknown or unsupported profiles fail closed. There is no RP13 compatibility fallback.
- WSS may protect a browser-to-gateway network hop, but it is not a substitute for RP13E message authentication or end-to-end security.

## Current implementation gate

The RP13E repository currently describes itself as a workbench containing draft profile documents, registry data, and example vectors—not a complete protocol implementation. Its interoperability matrix marks authentication, replay protection, anti-downgrade, and cross-runtime conformance NOT RUN. The security peer table is specified but not implemented, and the repository says its runtime patch and CI are not installed.

Accordingly, Canoe does not invent a 19-byte packet layout, tag size, crypto suite, or security claim. The previous RP13-only WebSocket frame builder is no longer exposed as Canoe's browser protocol path. Its relay is not an RP13E relay and must not be presented as one.

## Activation requirements

The RP13E adapter may be enabled only after the protocol repository provides:

1. An authoritative, versioned envelope byte layout and crypto suite.
2. A reference encoder/decoder with key/session handling.
3. Counter/replay-window and anti-downgrade behavior with explicit failure codes.
4. Normative golden vectors, including malformed, boundary, and tamper cases.
5. Passing browser JavaScript and gateway/runtime conformance tests.
6. A documented peer provisioning and key-rotation path that keeps secrets out of browser storage and URLs.

Once those gates pass, Canoe should consume the implementation and vectors rather than fork or re-specify the protocol locally.

## Integration sequence

1. Complete the RP13E runtime and normative security contract in abbotkinney/rp13e.
2. Add the browser-facing RP13E adapter and gateway session API.
3. Connect Canoe's portal, local-network, and internet transports to that single adapter.
4. Apply identity, capability, privilege, and human-attention policy at the gateway.
5. Add CI that runs the RP13E golden vectors through browser and gateway adapters.

## Scope

This change establishes Canoe's single-protocol product direction and removes the old RP13 demo from the browser entry page. It does not claim that RP13E runtime security or Android hardware integration is complete.
