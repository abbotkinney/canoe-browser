# Canoe Browser

**An offline-first browser project built around resolvable, verifiable resources.**

Canoe Browser is the browser project. It is not the resolver itself, and it is not a skate-rhythm game. This repository establishes the product boundary and architecture so implementation can grow without confusing the browser with Phonecian Oscar's separate resolver.

## What we are building

A lightweight browser experience for opening, inspecting, saving, and revisiting resources when connectivity is limited or unavailable. It should make the difference between a resource, a reference to that resource, and permission to retrieve it visible to the user.

The browser is the user-facing application. It owns navigation, tabs or workspaces, rendering, local history, saved/offline content, and the interaction model.

## Relationship to Oscar-resolve

The existing public project [abbotkinney/oscar-resolve](https://github.com/abbotkinney/oscar-resolve) is a separate, reusable resolution and policy component. Canoe Browser may call it through a defined adapter; it should not copy its implementation or silently absorb its authority model.

| Concern | Canoe Browser | Oscar-resolve |
|---|---|---|
| Primary job | Let a person browse and work with resources | Resolve a structured reference under explicit rules |
| User interface | Address/navigation UI, tabs, reader/viewer, saved items | CLI and a small resolver-inspection demo |
| Input | Human navigation intent, URLs, local files, resource references | RESOLVE request plus bounded budget |
| Output | Rendered page/content, saved item, navigation result | OK, DEFER, or REFUSE with bounded data |
| State | Browser history, tabs/workspaces, offline library, preferences | Registry of verified tables, objects, routes, and policy grants |
| Security boundary | Origin isolation, safe rendering, permissions, storage controls | Reference validation, digest verification, capabilities, budget gate |
| Network | Browser transport/navigation layer, when enabled | Does not fetch route targets or act as a transport |
| Offline role | Presents locally available content and reports missing content | Resolves locally registered objects/tables and defers missing references |

**Important:** Oscar-resolve is not DNS, not a general URL resolver, not a web crawler, not a transport, and not a browser engine. Its digest checks establish byte integrity relative to an expected digest; they do not establish publisher identity or grant permission.

## Intended integration

1. Canoe Browser accepts a navigation target.
2. The browser classifies it as a web URL, local resource, or structured resource reference.
3. For a supported structured reference, an adapter asks the resolver for a bounded result.
4. The browser verifies and safely presents the returned content; it never treats a pointer as authority.
5. If the resource is absent, over budget, expired, or not permitted, the browser explains the DEFER or REFUSE result rather than pretending the page loaded.
6. Network access, if enabled, remains a separate browser transport decision with explicit user-visible controls.

The resolver must remain a component with a narrow interface. Browser navigation must not gain permissions merely because a reference resolves.

## Product principles

- Offline-first, but honest about what is and is not cached.
- Small, inspectable, and resource-frugal.
- Human-controlled navigation and explicit network access.
- Verifiable resources with clear provenance and integrity status.
- Safe content rendering; untrusted content is data, never executable authority.
- Separate browser UI, transport, storage, and resolver adapter.
- No background scanning, silent autorun, or hidden persistence.

## Current repository status

This repository currently contains the project charter and architecture boundary. It does **not yet contain a working browser engine, page renderer, network stack, offline cache, or resolver integration**. Those are implementation milestones, not completed features.

The resolver remains in its own repository: [Oscar-resolve](https://github.com/abbotkinney/oscar-resolve).

See [ARCHITECTURE.md](ARCHITECTURE.md) for the initial component map and implementation sequence.

## Shared frame architecture

Canoe's transport-neutral point/reference protocol proposal is recorded in [docs/VENETIAN_COMMON_FRAME_SPEC_V0.1.md](docs/VENETIAN_COMMON_FRAME_SPEC_V0.1.md). It defines the point-first ANNOUNCE → INQUIRE → LOCATE → TRANSFER model, including explicit forward and reverse pointing. It is a proposal pending a tested wire profile; no other project repository is changed by this document.

For the first lightweight Linux browser smoke test, see the [architecture and Luakit decision](ARCHITECTURE.md#browser-base-decision).


## Local VCF simulator

A dependency-free local prototype for the point-first exchange is available at [`prototype/vcf-simulator.html`](prototype/vcf-simulator.html). See [`prototype/README.md`](prototype/README.md) for run instructions and limitations. It demonstrates ANNOUNCE → empty-payload INQUIRE (subject hash in header) → LOCATE → TRANSFER, plus explicit forward/reverse traversal. It is not a networked or finalized wire implementation.


## VCF wire profile draft

The current proposed 13-byte profile is [Draft 0.2](docs/VCF_13_BYTE_WIRE_PROFILE_DRAFT_0.2.md), which adds peer capability advertisements and explicit NOT_AVAILABLE / AMBIGUOUS / UNSUPPORTED status replies. Draft 0.1 is retained as the earlier baseline.

A small dependency-free JavaScript codec is in [`prototype/vcf-wire.js`](prototype/vcf-wire.js). Open [`prototype/vcf-wire-tests.html`](prototype/vcf-wire-tests.html) for codec checks and [`prototype/vcf-peer-tests.html`](prototype/vcf-peer-tests.html) for a deterministic two-peer simulation. The peer simulation is local only; it does not contact machines or transports. These are draft-profile experiments, not a ratified standard or a deployed network implementation.


## VCF security profiles

The open-by-default security architecture is documented in [VCF Security Profiles Draft 0.1](docs/VCF_SECURITY_PROFILES_DRAFT_0.1.md): OPEN is the default for ordinary traffic, PRIVATE is opt-in, and SOS is a protected emergency class with no silent downgrade. This is a proposal only; Canoe does not yet implement encryption, key management, or SOS delivery. The design preserves the 13-byte VCF header and makes clear that routing metadata may remain visible even when payloads are encrypted.


## PRIVATE cryptographic profile proposal

The concrete first PRIVATE profile proposal is [VCF PRIVATE HPKE Profile Draft 0.1](docs/VCF_PRIVATE_HPKE_PROFILE_DRAFT_0.1.md). It selects RFC 9180 HPKE Auth mode with X25519/HKDF-SHA256/ChaCha20-Poly1305 and defines a VCF-bound envelope, verified key-binding requirements, replay handling, expiry, and downgrade policy. Its deterministic fixture and negative policy cases are in [the PRIVATE HPKE test vectors](prototype/vcf-private-hpke-test-vectors-draft-0.1.json). These are specifications and test fixtures only; Canoe does not yet implement HPKE or encrypted messaging. The draft explicitly documents that this one-message profile does not provide forward secrecy against recipient long-term key compromise.
