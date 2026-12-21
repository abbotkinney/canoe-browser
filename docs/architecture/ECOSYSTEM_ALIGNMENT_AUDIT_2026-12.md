# Canoe / LWeb / RP-13 / RP-13E / Venice Bridge Alignment Audit

**Audit date:** 2026-12-09  
**Status:** architecture review and proposed governance; not a protocol ratification.

## Executive decision

Adopt a **shared resource-semantic model with separate, versioned wire profiles and application protocols**.

- **Canoe** owns the human-facing browser: navigation, workspaces, safe rendering, local history, saved/offline resources and explicit user controls.
- **LWeb** should own the transport-independent resource and operation vocabulary once its specification is defined. Its current public README contains only a project heading; this audit does not invent an LWeb wire contract.
- **RP-13 v1 and RP-13E v2** remain distinct compatibility contracts. Neither is silently redefined by Canoe or Venice Bridge.
- **VCF** remains a Canoe-originated proposal for point/reference discovery and transfer orchestration. It is not yet a ratified common frame.
- **Venice Bridge** owns mesh routing, relay, deduplication, store-and-forward and transport adapters.
- **BeachBoard** owns its public-board event model and deterministic feed projection. board.rs is not the browser UI and is not the universal network envelope.
- **Oscar-resolve** remains a separate bounded reference-resolution and policy component. A resolved pointer is not identity, permission, content or transport.

Commonality belongs at the **resource semantics and adapter contracts**, not in a forced single packet layout.

## Canoe ethos

Canoe is an offline-first browser for opening, inspecting, saving and revisiting resolvable, verifiable resources. It should be lightweight, inspectable, resource-frugal and human-controlled. It must make the distinction between a resource, a reference to it, and permission to retrieve it visible to the user.

Canoe owns navigation, tabs/workspaces, rendering, local history, saved/offline content and the interaction model. Network transport is separate and permissioned. Untrusted content is data, never executable authority. Canoe must report unavailable, deferred, denied, stale and integrity-failed states honestly. It must not silently turn resolution into authorization or network access.

The community vision—local music, people, services, applications and disconnected peers—fits as resources Canoe can discover and present. It does not require Canoe to become the mesh router or own every application's business rules.

## Evidence reviewed

| Repository/source | Evidence observed | Establishes | Does not establish |
|---|---|---|---|
| Canoe README and ARCHITECTURE on main | Browser/resolver boundary; offline-first principles; implementation status called out | Product boundary and intended sequence | Completed browser engine, network stack or resolver integration |
| Canoe VCF 13-byte draft | Candidate header; 64-bit LE subject hash; proposed ANNOUNCE/INQUIRE/LOCATE and TLVs | Experimental point-exchange proposal | Ratified assignments or RP-13E interoperability |
| Canoe PR #1 and #2 | Both open and unmerged; PR #2 scopes plaintext UDP V1 | Work intentionally under review | Approval to merge or change either PR |
| RP-13E README / INTEROPERABILITY | v2 target runtimes and conformance categories; matrix says NOT RUN | Target vs demonstrated conformance distinction | Cross-runtime PASS |
| RP-13E TABLE-DEMO-FIXTURE-V1 | Anchors and atoms fixtures; tables.bin is JSON demo, not normative RPEX binary | Useful table experiments and corrected vectors | Frozen interoperable binary table format |
| RP-13E registry | Registry 1.1.0 with action profiles 0 and 1 | Narrow current action-profile registry | Complete universal opcode/resource registry |
| RP-13E SECURITY-PEER-TABLE-AND-CI | 32-slot open-addressed peer table with tombstones and bounded probing; CI targets not all present | Specific implementation contract and explicit gaps | Runtime implementation or CI completion |
| LWeb README | Only a project heading | No visible public specification in README | Any LWeb opcode, table, frame or conformance rule |
| Venice Bridge architecture branch | board.rs, mesh/types, BeachBoard scope freeze and gossip ledger docs | Application/mesh/security boundary | Equivalence of every branch/module |
| Chirp Bridge UNIFIED_CODEBASE | 13-byte BridgeHeader reference and transport implementations | Observed legacy 13-byte format | Byte identity with RP-13E or VCF semantics |

## Layer ownership

| Layer | Owner | Responsibilities | Must not absorb |
|---|---|---|---|
| User experience | Canoe | Navigation, display, workspaces, local library, browser permissions, status | Mesh routing, registry authority, board aggregation |
| Resource semantics | LWeb (pending definition) | Resource identity, references, generic operations, capabilities, transport-independent semantics | Radio framing, browser UI, app-specific events |
| Resolution/policy | Oscar-resolve | Reference parsing, local lookup, digest checks, bounded budgets, OK/DEFER/REFUSE | Network fetching, browser permissions, publisher identity claims |
| Point exchange | VCF proposal | ANNOUNCE, INQUIRE, LOCATE, explicit forward/reverse references, transfer coordination | Replacing RP-13/RP-13E or defining application payloads |
| Wire profiles | RP-13 v1 and RP-13E v2 | Exact layouts, code assignments, compatibility and security rules | Silent reinterpretation by other projects |
| Mesh transport | Venice Bridge | Routing, deduplication, relay, store-and-forward, INV/REQ sync, expiry | Board UI or universal app semantics |
| Board application | BeachBoard | Post/Vote/Reply/Resolve codec, immutable event IDs, feed projection, optional authenticated authorship | Mesh envelope, encryption, browser UI, private messaging, voice |

## Compatibility matrix and non-equivalences

| Concept | Canoe VCF draft | RP-13 / RP-13E | Venice Bridge / BeachBoard | Required treatment |
|---|---|---|---|---|
| 13-byte frame | Candidate VCF header: source, destination, radio labels, 64-bit LE subject hash, kind | RP-13E fixture has a 13-byte sample, but not shown to share VCF layout | Mesh has its own header and frame types | Same length does not mean same format. Require explicit adapters and vectors. |
| Subject/resource key | 64-bit LE subject hash | Profile-specific IDs and fields | Mesh event/frame ID is 56-bit; board events target other event IDs | Keep identifiers typed and namespaced. No implicit cast. |
| Opcode/message kind | Draft 0x12–0x14 proposals | RP-13/RP-13E own their registries | T_BOARD is a mesh frame type; BoardEvent has payload kinds 0–3 | Separate registries and code spaces. |
| Endianness | LE for VCF subject hash and TLV lengths | RP-13E uses field-specific layouts, including BE coordinate pairs | BeachBoard codec writes u32/u64/i64 values BE | Endianness is per field/profile. |
| Tables | Locator TLVs and resource references proposed | RP-13E anchor/atom/expansion and peer-security tables | Mesh type registry, membership and board feed projections | Distinguish wire tables, lookup tables, projections and registries. |
| Authentication | VCF's 64-bit hash is not authentication | RP-13E peer keys, counters and anti-downgrade | BeachBoard optionally verifies enrolled Ed25519 authorship | Explicit identity profile; hashes and route IDs are not identity. |
| Encryption | Not supplied by current VCF draft | RP-13E security profile is separate | BeachBoard freeze says no encryption; separate modules own crypto | Do not retrofit crypto into Canoe UDP V1 or BeachBoard. |
| Transfer | Semantic transfer after locator resolution | Profile-specific transfer mechanisms | Mesh carries T_BOARD; larger payloads exceed compact headers | Explicit adapters and bounded fragmentation. |

### Concrete mismatch

BeachBoard's event codec permits payloads up to 1,024 bytes and uses its own version/kind fields and big-endian integer encoding. VCF's header is a routing/reference envelope. The mesh event ID is not the VCF subject hash. An adapter must carry typed mappings and preserve original identifiers; it must not overwrite either ID or re-encode board fields as VCF fields.

## Board revision findings

The inspected Venice Bridge architecture branch defines immutable Post, Vote, Reply and Resolve events, a strict versioned codec, T_BOARD publication and deterministic feed projection. Later additions support optional authenticated authorship using an enrolled Ed25519 identity; the code explicitly says this authenticates but does not encrypt public gossip.

The scope-freeze document keeps BeachBoard public and excludes private messaging, encryption, voice signaling and transport-security responsibilities. The gossip-ledger document separates mesh header, transport, application payload, membership and Proof-of-Prudence ledger.

The inspected board.rs blob on architecture/adapter-first-core-v1, feature/adapter-contract-v1, feature/adapter-contract-v1-clean, and audit/beachboard-event-prompts-vnote-dtn was identical (blob SHA c3412a5e4ac1236cbaad2c794edec0505b38951bf922c41f4e7b1dc466d4e83e). Those branch snapshots do not provide three distinct implementations to choose between. The architecture-branch file history shows it introduced as event/feed code, not as an earlier generic envelope. This does not rule out an older design elsewhere; that history has not been established here.

**Decision:** retain the immutable event/feed architecture. Build a Canoe adapter over it. Keep generic transport envelopes in the mesh/transport layer, not board.rs.

## Canoe ↔ BeachBoard integration contract

Canoe should consume BeachBoard through a versioned application adapter, not parse raw mesh frames in the browser.

Minimum operations:
- describe(resource_ref) → board identity, schema version, capabilities, availability and provenance.
- read_feed(cursor?, filters?) → stable page of records plus continuation metadata.
- read_event(event_ref) → one immutable event, if available.
- submit_event(command) → accepted/rejected result plus created event reference.
- subscribe(resource_ref, cursor?) → updates or pollable change cursor.
- get_status(resource_ref) → online/offline/deferred/stale/permission-denied state.

The adapter MUST:
- keep resource reference, mesh event ID and board target ID as distinct typed values;
- preserve event IDs and original payload/version;
- validate lengths and event kinds before display;
- render user content as untrusted text, not executable markup;
- expose authenticated-author status separately from encryption and transport provenance;
- surface orphan replies, pending sync and eventual consistency honestly;
- require explicit user action for state-changing commands;
- return structured errors and make write retries idempotent;
- remain transport-neutral so local API, Wi-Fi, mesh peer or later RP-13E adapters can implement it.

The browser should not import BeachBoard Rust internals or duplicate vote/feed aggregation rules.

## Governance and change-control decision

1. One owner per contract. Each repository owns its specification and implementation.
2. A Markdown filename or RFC heading does not confer authority. Normative status requires explicit status, owner, version, authority hierarchy and change control.
3. Every registry entry needs namespace, numeric value, symbolic name, version, status, owner, payload schema, unknown-value behavior, compatibility rules and vectors.
4. Numeric values are not shared across namespaces by assumption. T_BOARD, BoardEvent kinds, RP-13 opcodes, RP-13E profile IDs and VCF kinds remain distinct.
5. Frozen profiles stay frozen. Changes require a new proposal and compatibility evidence.
6. Planned runtimes, CI targets and hardware tests remain NOT RUN until evidence exists.
7. Protocol changes require an independent reviewer, exact-head review and preferably an independent vector consumer.
8. No silent merge. Existing Canoe PR #1 and #2 remain open, draft/unmerged as observed. This audit creates a separate draft PR only.

## Audit limitations

- LWeb currently has only a README heading visible in its default branch; recover its intended semantics from history/issues or author a new proposal rather than guessing.
- The RP-13 v1 repository was not conclusively identified in this audit; RP-13E says v1 interoperability is validated separately.
- RP-13E's interoperability matrix reports runtime categories NOT RUN. Its table demo is not a normative binary table format.
- Exact deployed branch/test status for every Venice Bridge adapter was not verified.
- The claim that board.rs once acted as a generic envelope remains unverified; the inspected branch history does not show that role.

## Proposed sequence

1. Adopt this ownership map as an architecture decision, not a wire protocol.
2. Recover/document LWeb's resource and operation vocabulary.
3. Publish a typed cross-repository registry map without changing assignments.
4. Specify the Canoe ↔ BeachBoard adapter and implement read-only feed first.
5. Add writes only after authorization, duplicate/retry, moderation and actor policy are defined.
6. Build profile-local golden vectors, then adapter translation vectors.
7. Add CI only for commands/targets that exist; mark missing runtimes NOT RUN.
8. Obtain independent review before changing protocols or existing PRs.
