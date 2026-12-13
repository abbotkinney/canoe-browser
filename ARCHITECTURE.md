# Canoe Browser — Architecture

## Product direction

Canoe is the native browser and resource navigator for the local Venice network (for example, venice.local). It should let people discover and navigate local services, pages, music, and resources on a Wi-Fi LAN even when that LAN has no internet connection. Chrome is optional and is not the local-network control plane.

Canoe also supports ordinary web navigation when connectivity exists. Local discovery, browser rendering, and VCF exchange are separate subsystems.

## System boundaries

```text
Person
  |
  v
Canoe Browser UI
  |-- Navigation controller (web URL / local service / saved item / VCF reference)
  |-- Content renderer (currently Android System WebView)
  |-- Local home/catalogue
  |       |
  |       v
  |   Discovery adapter (Android NSD / mDNS-DNS-SD)
  |
  |-- VCF adapter (native UDP; separate from web traffic)
  |
  +-- Ordinary browser networking (HTTP/HTTPS; not tunneled through VCF)
```

## Four distinct responsibilities

- **Browser:** human navigation, rendering, history/workspaces, saved content, downloads, and clear errors.
- **Discovery:** which services advertise on this LAN and where they can be reached.
- **Resolver:** whether a structured reference can be resolved under bounded registry/capability/budget rules.
- **Transport:** how bytes move between endpoints.

These responsibilities are complementary, not interchangeable. Oscar-resolve remains a separate optional component; its route records do not perform network connections. Digest verification checks content integrity against an expected digest, not publisher identity.

## Android renderer clarification

The current Android app uses Android System WebView. It does not launch or require the Chrome browser app. Android System WebView is a system-provided rendering component and may share Chromium technology with Chrome. Accurate statement: Chrome app is not a dependency; Android System WebView is the renderer dependency.

Keep WebView for the first local-discovery milestone. If a later requirement explicitly excludes the system WebView runtime, evaluate GeckoView or another embeddable engine separately.

## Local network behavior

- venice.local is a friendly local entry point only when the LAN's mDNS/DNS configuration or a local landing service provides it.
- Canoe must still provide a useful local home screen when no landing service exists.
- Treat .local as link-local/mDNS naming, not a globally routable internet domain.
- Show resolving, available, unavailable, and unsupported service states.
- Do not silently fall back from an unavailable local service to an unrelated internet search.
- Discovery must be bounded and user-controllable; no background network scanning.
- Acquire a Wi-Fi multicast lock only while discovery is active when required, and release it on stop, lifecycle exit, or error.

## Navigation target types

| Target | Handling |
|---|---|
| Ordinary HTTP(S) URL | Existing browser renderer/network stack |
| Discovered local web service | Open its resolved local HTTP(S) endpoint |
| Saved offline resource | Open from Canoe's offline library |
| VCF structured reference | Route to native VCF adapter |
| Unsupported/unavailable local service | Explain state; do not silently redirect |

## Implementation sequence

### Phase 0 — Product and interface boundaries
- Keep browser UI, local discovery, VCF transport, ordinary web networking, storage, and optional resolver adapter separate.
- Define a platform-neutral discovered-service model.
- Preserve the open/plaintext VCF V1 decision.

### Phase 1 — Browser shell and offline library
- Address/navigation input with target classification.
- Back, forward, reload, and workspace model as implemented.
- Explicit save/import of local resources and honest offline states.
- Make no claim of a full browser engine beyond the renderer actually used.

### Phase 2 — Android local discovery
- Implement an Android NSD adapter using platform APIs.
- Browse only explicitly supported service types.
- Bound result counts and TXT metadata; handle service loss and network changes.
- Provide explicit start/stop/refresh controls.
- Test on a LAN with WAN disconnected.

### Phase 3 — Native local home and navigation
- Display discovered services, saved resources, and empty/offline states.
- Open supported local HTTP(S) services in the existing renderer.
- Route VCF references through the native VCF adapter.
- Add a local landing/catalogue service only when implemented and tested.

### Phase 4 — Optional resolver adapter
- Define a versioned request/response contract and bounded budgets.
- Preserve OK / DEFER / REFUSE distinctly.
- Verify returned bytes before presentation.
- Never interpret a resolved pointer as identity, permission, or executable code.

### Phase 5 — Opt-in device integration
- Document user-controlled default-link handling where supported.
- Offer user-approved shortcuts and launch workflows.
- Do not silently change defaults, auto-launch on arbitrary networks, or take over captive-portal behavior.

### Phase 6 — Field validation
- Test service discovery/loss, network switching, WAN-off operation, unsupported types, and stale entries.
- Record device/OS versions and distinguish CI from physical-device results.
- Test malformed references, missing objects, expired resources, and digest mismatches.

## VCF architecture

Canoe's shared protocol contract is documented in docs/VENETIAN_COMMON_FRAME_SPEC_V0.1.md. It is an architecture proposal, not a claim of implemented interoperability. The core exchange is point-first: ANNOUNCE (locator may be empty) → INQUIRE → LOCATE → TRANSFER. Forward and reverse are explicit point-traversal semantics. A pointer is not content, identity, authorization, or a transport.

The current 13-byte profile and Android UDP implementation are separate from mDNS/DNS-SD. The subject hash is a matching key, not a locator, identity proof, authorization token, or cryptographic digest.

## Security and V1 constraints

The current VCF V1 decision is OPEN plaintext: no encryption, TLS/DTLS, key exchange, or cryptographic enrollment; no sender identity proof. Checksums may detect accidental corruption but do not authenticate senders. Apply bounded parsing, size limits, expiry, duplicate suppression, and abuse controls where appropriate. Explain that open transport is observable and unauthenticated.

These V1 constraints do not remove the need for safe content rendering, explicit user controls, or clear warnings about untrusted local services.

## Non-goals

- Requiring Chrome to browse Venice.local.
- Replacing Android System WebView in the first discovery milestone.
- Building a general-purpose DNS server or network scanner.
- Automatically installing Canoe, changing browser defaults, or launching without consent.
- Treating mDNS/DNS-SD as secure identity.
- Proxying arbitrary browser traffic through VCF or Oscar-resolve.
- Adding encryption to the current VCF V1 path.

## Current implementation status

The Android proof app contains a minimal browser shell using Android System WebView, a Venice.local home directory, bounded DNS-SD discovery for advertised local HTTP/HTTPS services, a bounded publisher catalogue reader, offline MHTML saves, and a separate native UDP LAN page-exchange path. The home directory also includes a curated LoRa/mesh Internet resource guide. Ordinary HTTP/HTTPS traffic uses the phone's internet connection and is not tunneled through VCF/UDP or LoRa. The current Android app is a proof-of-concept, not a full browser replacement; downloads, extensions, and tabs are not implemented. CI and device-level verification must be reported separately.
## Native host runtime adapter

Canoe now defines a shared host contract (`getInfo`, `listCapabilities`, `requestCapability`, `invoke`). The first native implementation is the Android host adapter in `CanoeRuntimeBridge.kt`, attached only to the app-owned Venice.local home page and detached before Internet navigation or offline archive viewing. It maps service discovery to Android NSD and UDP peer lifecycle to the existing Canoe transport service. Capabilities are separately approved in-app and are not persisted as blanket grants. LoRa and USB/serial remain unadvertised until real hardware drivers are installed. See [CANOE_NATIVE_HOST_ADAPTER_V1.md](docs/CANOE_NATIVE_HOST_ADAPTER_V1.md).
