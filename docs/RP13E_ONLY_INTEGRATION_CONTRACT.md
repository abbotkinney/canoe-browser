# Canoe RP13E-only integration contract

**Decision:** RP13E v2 is Canoe's sole native protocol profile.

Canoe is not a generic protocol negotiation client. It must not expose RP13 and RP13E as user-selectable modes, automatically downgrade, or treat WSS as a replacement for protocol-level authentication.

## Invariants

- One protocol identity across LoRa, Wi-Fi, USB, and IP transports.
- The transport adapter carries RP13E messages; it does not reinterpret the security envelope.
- Authentication, replay protection, anti-downgrade, peer capabilities, and authorization are enforced before inner-frame processing.
- The trusted gateway/runtime owns peer secrets and replay state.
- Browser code does not store shared fleet PSKs, expose keys in URLs, or grant itself privilege.
- Unknown profile versions, malformed envelopes, failed authentication, replay, and unsupported capabilities fail closed.
- No RP13 fallback path is exposed in Canoe's normal UI or connection flow.

## Current blocker

The current RP13E repository explicitly says it is a workbench, not a complete protocol implementation. Its conformance matrix marks authentication, replay, anti-downgrade, and all runtime conformance as NOT RUN. The security-peer-table design is specified but its runtime patch and tests are not installed. Therefore Canoe cannot honestly instantiate an RP13E session yet.

The previous Canoe internet demo sent 13-byte RP13 frames. That is not RP13E. It is no longer exposed as the Canoe protocol interface and its relay must not be used as an RP13E endpoint.

## Required upstream contract

Before enabling the adapter, RP13E must supply:
1. Frozen envelope bytes, field offsets, endianness, algorithm suite, and tag semantics.
2. Reference encoder/decoder and deterministic key/session setup.
3. Counter/replay-window rules, wrap behavior, and anti-downgrade result codes.
4. Peer-table implementation, secure key erasure, and capability admission.
5. Golden vectors for valid, invalid, tampered, replayed, downgraded, and boundary inputs.
6. Passing browser JavaScript and gateway/runtime conformance.

Canoe then consumes those exact artifacts; it must not invent a local packet format or fork crypto behavior.

## Product UI

Show the user's peer/endpoint identity, whether the RP13E session is authenticated, transport health, and actions authorized by the gateway. Do not show a plaintext/encrypted mode selector. If the secure session cannot be established, show a clear unavailable/rejected state and do not silently retry with RP13.
