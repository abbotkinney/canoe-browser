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

This repository currently contains the project charter, architecture boundary, a minimal Android WebView browser shell, and a separate native UDP LAN proof app. The Android browser shell can open ordinary HTTP/HTTPS pages using Android System WebView and the phone's normal internet connection. It is an initial browser shell, not a replacement browser engine or a complete offline browser. The VCF UDP transport is a separate local-network feature; it does not carry ordinary web traffic. See [Android app instructions](android/udp-demo/README.md).

The resolver remains in its own repository: [Oscar-resolve](https://github.com/abbotkinney/oscar-resolve).

See [ARCHITECTURE.md](ARCHITECTURE.md) for the initial component map and implementation sequence.

The Android Venice.local home screen includes a **LoRa & mesh field guide** with direct links to Meshtastic, MeshCore, Reticulum, ChirpStack, The Things Network, and LoRa Alliance resources. These are opened as ordinary HTTPS pages over the phone's internet connection; VCF/UDP remains a separate LAN/offline page-sharing transport. See the [Android app guide](android/udp-demo/README.md#lora-and-mesh-internet-directory).

## Shared frame architecture

Canoe's transport-neutral point/reference protocol proposal is recorded in [docs/VENETIAN_COMMON_FRAME_SPEC_V0.1.md](docs/VENETIAN_COMMON_FRAME_SPEC_V0.1.md). It defines the point-first ANNOUNCE → INQUIRE → LOCATE → TRANSFER model, including explicit forward and reverse pointing. It is a proposal pending a tested wire profile; no other project repository is changed by this document.

For the first lightweight Linux browser smoke test, see the [architecture and Luakit decision](ARCHITECTURE.md#browser-base-decision).

## Local VCF simulator

A dependency-free local prototype for the point-first exchange is available at [`prototype/vcf-simulator.html`](prototype/vcf-simulator.html). See [`prototype/README.md`](prototype/README.md) for run instructions and limitations. It demonstrates ANNOUNCE → empty-payload INQUIRE (subject hash in header) → LOCATE → TRANSFER, plus explicit forward/reverse traversal. It is not a networked or finalized wire implementation.

## VCF wire profile draft

The current proposed 13-byte profile is [Draft 0.2](docs/VCF_13_BYTE_WIRE_PROFILE_DRAFT_0.2.md), which adds peer capability advertisements and explicit NOT_AVAILABLE / AMBIGUOUS / UNSUPPORTED status replies. Draft 0.1 is retained as the earlier baseline.

A small dependency-free JavaScript codec is in [`prototype/vcf-wire.js`](prototype/vcf-wire.js). Open [`prototype/vcf-wire-tests.html`](prototype/vcf-wire-tests.html) for codec checks and [`prototype/vcf-peer-tests.html`](prototype/vcf-peer-tests.html) for a deterministic two-peer simulation. The peer simulation is local only; it does not contact machines or transports. These are draft-profile experiments, not a ratified standard or a deployed network implementation.

## VCF V1 transport decision: OPEN, plaintext, minimal

| V1 transport setting | Decision |
|---|---|
| Canonical profile | OPEN plaintext |
| Fixed header | 13 bytes |
| Payload | Directly follows header |
| Encryption/key setup | Not part of V1 |
| Sender identity proof | Not provided by VCF |
| Optional link checksum | Allowed for accidental corruption detection only |

**The canonical V1 transport baseline is the existing 13-byte VCF header followed by the application payload in plaintext.** Ordinary V1 communication does not require encryption, cryptographic identity enrollment, key exchange, signatures, or an encrypted envelope. This is an intentional open-network design choice: simple communication and low-overhead transport take priority.

- Keep the 13-byte header, byte offsets, subject-hash semantics, and proposed message-kind assignments unchanged.
- Do not add the VCP1/HPKE envelope to ordinary V1 packets.
- Do not perform per-message cryptographic setup or require users/devices to provision keys to participate.
- A transport may use a CRC/checksum when appropriate to detect accidental corruption. This does not authenticate the sender or prevent deliberate tampering.
- Treat payloads and routing metadata as observable on shared or untrusted transports. The UI must describe this plainly; OPEN is not confidential or authenticated.
- Apply bounded parsing, packet-size limits, rate limiting, duplicate suppression, expiry, and transport-specific abuse controls as appropriate. These do not require global identity enrollment.
- No automatic encryption fallback, hidden identity system, or assumption that a source address proves who sent a packet.

PRIVATE/HPKE and protected SOS are **deferred research proposals, not V1 transport features or requirements**. Their documents and test fixtures are retained for historical design reference only. They must not block, complicate, or add bytes to the V1 OPEN packet path. Any future protected lane requires a separate explicit product decision and review.

This decision does not mean privacy is suspicious or that every application must send everything publicly. It means Canoe's basic transport does not impose encryption as the price of participation. Applications remain responsible for clearly identifying sensitive content and obtaining user consent before sending it over an observable network.


## Packet size and transport budget

Use the local [VCF Packet Inspector](prototype/packet-inspector.html) to decode a frame's 13-byte header and calculate payload efficiency and theoretical raw serialization time for a selected link rate and maximum frame size. The [V1 packet budget and measurement plan](docs/VCF_V1_PACKET_BUDGET_AND_MEASUREMENT.md) defines the formulas and the measurements required before making real throughput claims. The calculator is not a live transport benchmark.


## Transport benchmark log analyzer

The local [Transport Benchmark Analyzer](prototype/transport-benchmark.html) reads CSV event logs from actual TX/RX experiments and calculates delivery ratio, payload goodput, retries, duplicates, missing frames, and latency percentiles. It is an offline analyzer, not a live network monitor. Its CSV schema and metric assumptions are documented in [VCF V1 Packet Budget and Measurement Plan](docs/VCF_V1_PACKET_BUDGET_AND_MEASUREMENT.md).


## Two-machine UDP transport test

A standard-library Python 3 benchmark adapter is available at [prototype/udp-vcf-bench.py](prototype/udp-vcf-bench.py). It sends OPEN VCF-header datagrams over UDP, returns acknowledgements, and writes sender/receiver CSV logs. See [the runbook](docs/VCF_V1_PACKET_BUDGET_AND_MEASUREMENT.md#two-machine-open-udp-benchmark) for commands, firewall scope, and measurement caveats. First run `python3 prototype/udp-vcf-bench.py self-test` for a local loopback check. This does not substitute for an actual two-machine run.


## Native Android UDP proof

A minimal Android app scaffold for plaintext VCF-over-UDP is now in [android/udp-demo](android/udp-demo/README.md). It provides a manual-IP LAN sender/listener, experimental DATA/ACK frames, and local TX/RX/ACK CSV telemetry. The app is source-only until the Android CI build and two-physical-device test pass; it is not yet a published/installable APK. The first test requires both phones to remain on the same Wi-Fi LAN while the WAN/internet connection is disconnected.


## Canoe as the native browser for Venice.local

The product direction is for Canoe to be the native browser and resource navigator for the local Venice network. Chrome is optional and is not the local-network control plane. Canoe should provide a useful local home screen, discover explicitly advertised services using mDNS/DNS-SD, and navigate local resources while the Wi-Fi LAN has no internet connection.

Keep three systems separate:
- browser rendering and navigation;
- local service discovery (Android NSD/mDNS-DNS-SD);
- native VCF resource exchange over its own transport.

The current Android renderer is Android System WebView; the app does not launch the Chrome browser app. The NSD discovery adapter, local-service catalogue UI, and venice.local landing service are not implemented yet. See [the Venice.local browser architecture plan](docs/CANOE_VENICE_LOCAL_BROWSER_PLAN.md) and [ARCHITECTURE.md](ARCHITECTURE.md).
