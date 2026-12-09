# Cross-Profile Compatibility and Conformance Plan v0.1

**Status:** test plan; no conformance is claimed by this document.

## Objective

Prove each wire profile independently, then prove adapters preserve meaning. Do not create a mega-test suite that treats similar layouts as equivalent.

## Profile-local conformance

| Profile | Required tests | Evidence observed |
|---|---|---|
| Canoe VCF draft | 13-byte header encode/decode; exact offsets; subject hash LE; empty INQUIRE; TLV bounds; unknown TLV skip; duplicate singleton rejection; reversed-route LOCATE match; stable subject key through transfer | Draft vectors and local JS simulator/codec documented; no deployed cross-transport interoperability claim |
| RP-13 v1 | Exact frame layout, opcode behavior, malformed/boundary vectors, legacy compatibility | v1 repository not conclusively identified in this audit |
| RP-13E v2 | Frame/version validation; identity/prerequisite/bounds/lease gates; RPAT isolation; authentication/replay/anti-downgrade; RPEX expansion/atomic commit; anycast dispatch | INTEROPERABILITY document explicitly reports runtimes NOT RUN |
| Venice Bridge mesh | Frame parse/build, event ID bounds, dedup, relay TTL, expiry, store-and-forward, INV/REQ sync | Existing modules/docs identified; tests not executed in this audit |
| BeachBoard | Codec round-trip, malformed/truncated values, bounds, event ID uniqueness, duplicate delivery, out-of-order replies, vote dedup, resolve projection, authenticated vs legacy feed | Rust implementation and scope docs inspected; tests not executed in this audit |

## Adapter conformance

Adapters prove semantic preservation, not byte equality. Each vector records source profile/bytes, decoded typed resource or event, target operation, target bytes/API request, decoded target result, identifiers preserved or explicitly mapped, information not representable and expected failures.

Required negative tests:
- VCF subject-hash collision or ambiguous namespace lookup;
- unknown VCF kind;
- unknown RP-13/RP-13E opcode;
- BoardEvent target ID incorrectly supplied as VCF subject hash;
- 64-bit VCF subject hash truncated to 56-bit mesh event ID;
- unsupported endianness assumption;
- oversized BeachBoard payload sent as one fixed-size frame;
- legacy unauthenticated board event displayed as authenticated;
- resolved pointer treated as permission;
- digest treated as publisher identity.

## Canoe ↔ BeachBoard adapter

Start read-only:
1. Describe board resource.
2. Read first feed page.
3. Read event by typed event reference.
4. Preserve pagination/cursor and pending-sync state.
5. Verify unsafe text renders inert.
6. Simulate disconnected peer and return DEFER/offline state.

Then add writes:
1. Post with idempotency key.
2. Reply with explicit target post ID.
3. Vote under documented actor policy.
4. Resolve only with authorized capability.
5. Retry after lost response and prove exactly one event is created.

## Evidence format

Each report includes repository and exact commit SHA, profile/schema version, runtime/version, exact command, vector/test count, PASS/FAIL/NOT RUN, retained output or CI URL, hardware/firmware for device tests, independent reviewer and review SHA for protocol changes.

Never infer PASS from a planned workflow, unrelated green workflow, hand-entered summary, or test run against another SHA.

## CI sequencing

1. Do not add workflows that invoke nonexistent scripts or targets.
2. Inventory actual build/test commands per repository.
3. Add profile-local CI only after commands run locally.
4. Share vector files only where schemas are actually common; otherwise keep profile-specific vectors.
5. Add adapter integration CI after both endpoints independently pass their profile-local tests.
6. Keep hardware/ESP32 evidence separate from host-C evidence.
7. Keep RP-13 v1 and RP-13E v2 compatibility gates separate.

## Release gate

No profile or adapter is declared interoperable until profile-local tests pass on exact release SHA, adapter vectors pass, malformed/downgrade cases pass, compatibility matrix is updated, independent review is recorded, and unsupported capabilities/limitations are published.
