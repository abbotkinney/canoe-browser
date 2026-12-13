# Canoe Browser

**An offline-first browser project built around resolvable, verifiable resources.**

Canoe Browser is the browser project. It is not the resolver itself, and it is not a skate-rhythm game. This repository establishes the product boundary and architecture so implementation can grow without confusing the browser with Phonecian Oscar's separate resolver.

## Captive portal — current implementation focus

The Canoe captive portal is the front door for a Venice Network gateway. The selected gateway engine is [openNDS](https://github.com/openNDS/openNDS).

- [Canoe portal preview](captive-portal/index.html) — visual preview only; it does not grant access.
- [openNDS ThemeSpec adapter](captive-portal/opennds/theme_canoe.sh) — gateway-side login flow that delegates authorization to openNDS.
- [Gateway installation and requirements](captive-portal/opennds/README.md).

**Deployment status:** the adapter is committed but has not been installed or verified on a live Venice gateway. It requires an openNDS-capable router that routes the Venice client network to a working WAN. It cannot authorize clients on third-party hotspots or ordinary ISP gateways that do not run openNDS.

## Relationship to Oscar-resolve

The existing public project [abbotkinney/oscar-resolve](https://github.com/abbotkinney/oscar-resolve) is a separate, reusable resolution and policy component. Canoe Browser may call it through a defined adapter; it should not copy its implementation or silently absorb its authority model.

## Product principles

- Offline-first, but honest about what is and is not cached.
- Small, inspectable, and resource-frugal.
- Human-controlled navigation and explicit network access.
- Verifiable resources with clear provenance and integrity status.
- Safe content rendering; untrusted content is data, never executable authority.
- Separate browser UI, transport, storage, and resolver adapter.
- No background scanning, silent autorun, or hidden persistence.

## Current repository status

This repository contains the project charter, architecture proposals, prototypes, and the captive portal integration described above. It does **not yet contain a complete production browser engine or a deployed captive gateway**. The portal adapter is a gateway integration component, not a replacement for the gateway itself.
