# Canoe Browser

**An offline-first browser project built around resolvable, verifiable resources.**

Canoe Browser is the browser project. It is not the resolver itself, and it is not a skate-rhythm game. This repository establishes the product boundary and architecture so implementation can grow without confusing the browser with Phonecian Oscar's separate resolver.

## Android app — first usable browser build

The repository now includes a native Android WebView browser shell:

- Address/search bar with URL navigation.
- Back, Home, and Reload controls.
- Built-in home screen that opens without a network connection.
- HTTPS and HTTP page loading, including legacy captive-portal pages.
- JavaScript and DOM storage for modern websites.
- Android system handling for mailto: and tel: links.

**Build:** GitHub Actions workflow [Canoe Android APK](.github/workflows/android-apk.yml) builds a debug APK and uploads it as the `canoe-android-debug` workflow artifact. Open the workflow run and download its artifact. This is an early 0.1.0 browser shell, not yet a full Chromium replacement: tabs, downloads, bookmarks, private browsing, and RP13E transport integration are not implemented yet.

## What we are building

A lightweight browser experience for opening, inspecting, saving, and revisiting resources when connectivity is limited or unavailable. It should make the difference between a resource, a reference to that resource, and permission to retrieve it visible to the user.

The browser is the user-facing application. It owns navigation, tabs or workspaces, rendering, local history, saved/offline content, and the interaction model.

## Captive portal — current implementation focus

The Canoe captive portal is the front door for a Venice Network gateway. The selected gateway engine is [openNDS](https://github.com/openNDS/openNDS).

- [Canoe portal preview](captive-portal/index.html) — visual preview only; it does not grant access.
- [openNDS ThemeSpec adapter](captive-portal/opennds/theme_canoe.sh) — gateway-side login flow that delegates authorization to openNDS.
- [Gateway installation and requirements](captive-portal/opennds/README.md).

**Deployment status:** the adapter is committed but has not been installed or verified on a live Venice gateway. It requires an openNDS-capable router that routes the Venice client network to a working WAN. It cannot authorize clients on third-party hotspots or ordinary ISP gateways that do not run openNDS.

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

The Android 0.1.0 shell now provides basic browsing and an offline home screen. It is an early usable browser foundation, not yet a full browser product. The captive-portal gateway adapter is source-level integration only and has not been installed on a live Venice gateway. RP13E transport integration remains future work.

The resolver remains in its own repository: [Oscar-resolve](https://github.com/abbotkinney/oscar-resolve).

See [ARCHITECTURE.md](ARCHITECTURE.md) for the component map and implementation sequence.

## Shared frame architecture

Canoe's transport-neutral point/reference protocol proposal is recorded in [docs/VENETIAN_COMMON_FRAME_SPEC_V0.1.md](docs/VENETIAN_COMMON_FRAME_SPEC_V0.1.md). It defines the point-first ANNOUNCE → INQUIRE → LOCATE → TRANSFER model, including explicit forward and reverse pointing. It is a proposal pending a tested wire profile; no other project repository is changed by this document.

For the first lightweight Linux browser smoke test, see the [architecture and Luakit decision](ARCHITECTURE.md#browser-base-decision).

## Local VCF simulator

A dependency-free local prototype for the point-first exchange is available at [prototype/vcf-simulator.html](prototype/vcf-simulator.html). See [prototype/README.md](prototype/README.md) for run instructions and limitations. It demonstrates ANNOUNCE → empty-payload INQUIRE (subject hash in header) → LOCATE → TRANSFER, plus explicit forward/reverse traversal. It is not a networked or finalized wire implementation.

## VCF wire profile draft

The proposed 13-byte profile, including exact header offsets, little-endian subject-hash encoding, message-kind proposals, TLV locator format, and canonical vectors, is documented in [docs/VCF_13_BYTE_WIRE_PROFILE_DRAFT_0.1.md](docs/VCF_13_BYTE_WIRE_PROFILE_DRAFT_0.1.md).

A small dependency-free JavaScript codec is in [prototype/vcf-wire.js](prototype/vcf-wire.js). Open [prototype/vcf-wire-tests.html](prototype/vcf-wire-tests.html) in a browser to run the local test cases. These are draft-profile experiments, not a ratified standard or a deployed network implementation.

## Optional WebGPU visualization

[prototype/webgpu-point-layer.js](prototype/webgpu-point-layer.js) provides an optional offline point renderer. Its presentation-only contract and Canvas fallback requirements are described in [docs/WEBGPU-RENDERING.md](docs/WEBGPU-RENDERING.md). VCF wire semantics and trust decisions remain CPU-side.

## VCF GPU resource graph

The existing VCF wire codec, test vectors, and point-first simulator remain the CPU-side protocol reference. An optional WebGPU scene renderer is now available in [prototype/vcf-gpu-scene.js](prototype/vcf-gpu-scene.js), with a runnable [GPU graph demo](prototype/vcf-gpu-demo.html). It renders point nodes, explicit forward/reverse references, local thumbnail texture layers, and CPU-verified integrity states. See [docs/WEBGPU-RENDERING.md](docs/WEBGPU-RENDERING.md) for limits and trust boundaries. VCF remains a draft profile, not a ratified deployment.
