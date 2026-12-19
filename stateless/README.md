# Canoe Stateless — LWeb node

Canoe Stateless is the first user-facing LWeb product: a portable browser shell that acts as a local resource node. It requires no account, server-side session, or mandatory backend.

## LWeb v1 integration

- Loads the bundled Venice cartridge fixture and verifies the literal canonical anchor/state bytes, SHA-256, table hash, and state CRC before enabling local resolution.
- Resolves canonical lweb URIs, @venice aliases, and Canoe #lweb routes locally.
- Keeps #x256 in a separate parser; it validates the 19-byte representation only and does not claim RP13E authentication.
- Renders cartridge, anchor, state, and gateway references as local resource views. A resolved pointer is not fetched and grants no authority.
- Local navigation stays inside Canoe. HTTP(S) navigation and external directory links require explicit confirmation before leaving Canoe.
- Bookmarks remain local and can be exported/imported. LWeb references can be saved alongside HTTP(S) URLs.

## Node and identity boundary

The shell is a local LWeb node with a verified cartridge and local navigation/runtime surface. It does not mint a stable cryptographic device identity. If a trusted host advertises device.identity, the UI reports that capability; identity issuance, key custody, revocation, and privileged transports remain host responsibilities. Browser-only mode stays unprivileged.

## Offline behavior

The service worker precaches the resolver, fixture, shell, and runtime. Local LWeb resolution uses the bundled fixture and requires no DNS, HTTP, network discovery, or remote resolver. Ordinary HTTP(S) sites still require network access and explicit user handoff.

## Source of truth

lweb-spec-v1.js and lweb-spec-v1.json are vendored from abbotkinney/lweb PR #7 (src/lweb-spec-v1.js and fixtures/lweb-spec-v1.json). Keep these copies synchronized with the LWeb conformance contract; do not create a second resolver implementation here.

## Field console

The shell includes persistent Quiet, Sunlight, and LWeb appearance skins. The service worker caches the field console and the local Scene96 renderer for offline use.

- **Relay probe:** checks the public LWeb relay health endpoint and displays whether an authenticated host is connected. Relay availability is not radio availability.
- **Android LWeb host:** probes the loopback health API at 127.0.0.1:8765, then submits 13-byte frames to the native BLE bridge at 127.0.0.1:8766. The BLE bridge queues frames per connected GATT peer and reports peer count and GATT write failures. Both endpoints are loopback-only and restrict browser CORS to the Canoe origin.
- **Desktop RP13 bus:** falls back to the binary WebSocket at 127.0.0.1:8765 plus a separate JSON link-status WebSocket at 127.0.0.1:8767. The binary RP13 channel remains binary-only.
- **Image fax:** converts an image to the canonical 80x60 / 600-byte framebuffer and submits HELLO plus 60 FAX_DELTA rows. The host LoRa gateway serializes each peer's queue through stop-and-wait ACKs. The UI distinguishes queue submission from remote ACK; the receiver's complete 60-row reconstruction and resource CID are still required to prove fax completion.
- **Scene96 video fax preview:** deterministic 96-frame local playback. It is not currently transmitted as an RF video stream.

The browser only connects to loopback services that the local host has already started. It cannot create a radio, modem, BLE adapter, or privileged host capability from a web page.
- **Receiver verification:** enter the receiving Android node's Tailscale IPv4 address. Canoe reads its private read-only resource catalog and compares the published fax CID against the locally prepared 600-byte framebuffer. A matching CID proves the receiver published the exact image bytes; a local GATT write alone does not.


## Browser-to-browser mesh

The signed WebRTC peer discovery and DataChannel adapter is documented in [WEBRTC-MESH.md](WEBRTC-MESH.md). It requires host-provisioned short-lived RPJ sessions, pinned peer identity, explicit Sentinel authorization and Crawlway observation callbacks, plus both STUN and TURN ICE configuration.
