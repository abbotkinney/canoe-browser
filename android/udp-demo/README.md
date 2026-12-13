# Canoe Android UDP Demo

A minimal native Android proof-of-concept for plaintext VCF-framed UDP on a shared Wi-Fi LAN.

## Canoe web browser

The app includes a browser screen backed by Android System WebView. Open the app and tap **OPEN CANOE WEB BROWSER**, then enter a website or search term. It supports ordinary HTTP/HTTPS navigation, back, forward, reload, and a simple home page. It uses the phone's normal internet connection; it does not route web traffic through VCF/UDP, and it is not a full custom browser engine. Tap **SAVE OFFLINE** on an open HTTP/HTTPS page to create an app-private MHTML archive, then use **SAVED PAGES** to reopen it offline with JavaScript disabled. **SHARE SAVED PAGE POINTER** shares a `canoe://offline/<id>` reverse pointer and source URL as plain text. The pointer currently resolves only on the device that owns the archive. For device-to-device sharing, tap **FIND NEARBY CANOE PEERS** on both phones. The destination taps **RECEIVE PAGE**; it then advertises READY TO RECEIVE over a separate plaintext VCF-framed UDP status beacon on port 39016. The source can see which discovered peer is ready before sending. Manual LAN-IP entry remains available as a fallback. This transfers the MHTML archive over plaintext VCF-framed UDP port 39015, using stop-and-wait acknowledgements/retries and a SHA-256 integrity check. The receiving device assigns a new local page ID, so the received archive can be opened from SAVED PAGES and its own local reverse pointer. Both phones must be on a mutually reachable LAN and the receiver screen must remain open during transfer. The receiver accepts one page at a time, up to 20 MiB. This is not encrypted or authenticated; only share pages on a network you trust. Downloads, extensions, and tabs are not implemented.

## What it does

- Opens a UDP listener on port 39013 (configurable).
- Broadcasts plaintext node-presence beacons on UDP port 39014.
- Discovers nearby Canoe peers on the same broadcast-capable LAN. The main UDP test screen can select a peer to fill its IP/data port; the browser can select a discovered peer directly when sending an offline page.
- Stores a stable local node ID and a seven-day peer sighting directory in app-private SharedPreferences.
- Runs the listener and discovery beacon in a user-started Android foreground service with an ongoing notification, so the Activity can close while the node remains active.
- Sends test DATA frames to a selected or manually entered peer LAN IP and returns test ACK frames.
- Shows live peer presence, TX/RX packet and byte counters, ACK count, estimated missing ACKs/delivery ratio, and average sender-side ACK RTT.
- Persists aggregate telemetry counters locally across app restarts.
- Writes TX/RX/ACK CSV events to the app's private files directory and shares them through Android's share sheet.
- Offers a 100-packet test and a 300-packet / five-minute test.
- Uses the existing 13-byte VCF header.

No encryption, TLS, DTLS, key exchange, WebRTC, cloud signaling, STUN or TURN is used. Page-transfer kinds `0x71`–`0x74`, receiver-readiness kind `0x75`, and benchmark DATA/ACK kinds `0x7D`/`0x7E` are experimental and not registered VCF kinds. The page-transfer SHA-256 digest detects accidental corruption only; it does not authenticate the sender or protect page contents.

## First test

1. Build and install this app on two Android phones.
2. Connect both phones to the same Wi-Fi network.
3. On each phone, tap START BACKGROUND NODE. Keep Canoe notifications enabled so the foreground-service status is visible.
4. Wait for each phone to appear in SAVED / NEARBY PEERS. Tap the receiver peer on the sender.
5. On the receiver, confirm the ongoing Canoe notification is present.
6. On the sender, tap SEND 100 TEST PACKETS and check the logs/CSV.
7. For the offline proof, leave both phones on the same Wi-Fi but disconnect the router's WAN/internet uplink. Repeat with RUN 5-MINUTE TEST.\n8. For page sharing, open Canoe Browser on both phones and tap FIND NEARBY CANOE PEERS on both. Wait for each phone to appear in the nearby list. On the destination, tap RECEIVE PAGE and leave it waiting. On the source, tap SEND PAGE, choose a saved page, then choose the destination from the discovered peer list. Manual IP entry remains available if broadcast discovery is blocked. The destination should report a verified receipt and open the page. Both phones must remain on the same reachable LAN; the receiver screen must remain open.

The foreground service is user-started and keeps the local listener/discovery active after the Activity closes. On Android 13+, if notification permission is denied, the service may be less visible in the notification drawer, although Android still tracks foreground services in its active-apps/task-manager UI. Android may still stop processes under extreme resource pressure, after force-stop, or due to manufacturer battery policies; this is not a guarantee of permanent background execution. Reopen the app and start the node again if Android stops it.

## Build

Open this directory in Android Studio with JDK 17 and Android SDK 35 installed. Android Studio can generate the Gradle wrapper if one is not present. Then build the app debug variant and install it on both phones.

The repository does not currently include a Gradle wrapper. Earlier Android Gradle builds passed in GitHub Actions runs [48162535247](https://github.com/abbotkinney/canoe-browser/actions/runs/48162535247) and [48167098047](https://github.com/abbotkinney/canoe-browser/actions/runs/48167098047). LAN discovery revision run [48168371750](https://github.com/abbotkinney/canoe-browser/actions/runs/48168371750) failed while Maven Central returned HTTP 429 for dependency downloads; it did not produce an APK. Re-run CI before treating the latest code as build-verified. Physical-device validation is separate.

## Telemetry interpretation

- A peer is labelled ONLINE when its UDP presence beacon was seen within the last 15 seconds; otherwise it remains in the saved list as LAST SEEN.
- TX/RX counts and bytes are measured from actual application datagrams in this app. ACK delivery is the cumulative ACK count divided by cumulative TX count; it is a simple benchmark indicator, not a production reliability score.
- Average ACK RTT is measured at the sender using its monotonic clock. It is not a one-way delay measurement.
- The peer-presence indicator is not proof that the peer's data port accepts packets. Use the DATA/ACK test for end-to-end UDP reachability.

## CSV

File: files/canoe-udp-events.csv in the app's private storage. Use SHARE CSV RESULTS to pass the CSV contents to a compatible app. Events use:
event,seq,timestamp_ms,frame_bytes,payload_bytes,hop

The Android demo records elapsed realtime milliseconds. ACK RTT is calculated from sender-side elapsed realtime on the sender device; receiver one-way timing is not calculated.

## Limitations

- LAN discovery uses IPv4 UDP broadcast on port 39014; access points that block client-to-client traffic or broadcast packets may prevent discovery. Browser page sending uses the discovered peer address but the fixed page-transfer port 39015 (the beacon's advertised data port 39013 is for the benchmark listener). Manual IP entry remains available.
- Stable node IDs are locally generated and persisted; peer sightings are retained for seven days and are not authenticated.
- Sender/receiver roles use source/destination labels 1 and 2 for the benchmark. Discovery node IDs are beacon metadata, not part of the 13-byte VCF frame header.
- UDP is best-effort: loss, duplication and reordering are possible.
- The five-minute test sends one packet per second and reports acknowledgements; it is a proof harness, not a reliable messaging protocol.
- It demonstrates operation without internet only when both devices retain a shared reachable Wi-Fi LAN.
- It does not make devices communicate across separate isolated networks or with Wi-Fi disabled.


## Physical validation

- **User-confirmed on two Android phones:** nearby Canoe peer discovery and discovered-recipient selection both worked in the browser flow.
- **Previously user-confirmed:** cross-device offline-page transfer and opening the received saved page offline.
- **Implementation status:** receiver readiness is now implemented as a separate plaintext VCF-framed UDP beacon on port 39016. CI and two-phone physical validation are pending for this new feature.
- Packet-loss behavior and operation across Wi-Fi networks that block client broadcasts remain unverified.


## Native local web-service discovery (L1)

The Canoe Browser screen now includes **FIND LOCAL WEB SERVICES** / **STOP LOCAL SERVICE DISCOVERY**. This uses Android `NsdManager` to browse the explicitly supported DNS-SD service types `_http._tcp.` and `_https._tcp.` on the current LAN. It resolves service instances one at a time, keeps at most 32 results, bounds TXT metadata, and shows resolving/available/unavailable states. Tap the service list to open a resolved local HTTP(S) endpoint in the existing WebView renderer. Discovery stops when the browser Activity leaves the foreground and releases its Wi-Fi multicast lock. This is service advertisement discovery, not a network scan, and it does not authenticate services or transfer content. It is separate from existing UDP Canoe peer beacons on port 39014 and VCF page transfer on port 39015. Android build/CI and two-phone LAN validation are pending for this implementation.


## Venice.local home directory (L2)

The browser's **HOME** button now opens a built-in Venice.local directory rendered from local app content; it does not fetch a website, require DNS, or require an internet connection. The directory links to local HTTP/HTTPS service discovery, the saved/offline page library, receiving a page, and sharing a saved page with a nearby Canoe peer. The local action links are intercepted by Canoe and routed to the existing native flows. This is an initial local directory shell: it does not yet provide a hosted community catalogue, music index, user profiles, or automatic service metadata aggregation. Those require separately advertised local services and a later catalogue format.


## LoRa and mesh Internet directory

The Venice.local home screen includes **LoRa & mesh field guide**. It opens a curated directory of external documentation and clients over the phone's ordinary Wi-Fi/mobile internet connection:

- Meshtastic documentation and web client
- MeshCore
- Reticulum Network Stack
- ChirpStack
- The Things Network
- LoRa Alliance developer resources

The directory is a set of direct HTTPS links, not a proxy or a LoRa gateway. It keeps Meshtastic/MeshCore mesh networking distinct from LoRaWAN infrastructure. The Meshtastic web client may open normally but radio connection features depend on the embedded browser's Web Bluetooth/Web Serial support; USB Serial is primarily a desktop-browser path, so use the official Android Meshtastic app for dependable direct phone-to-radio control. Open a resource while online, then use **SAVE OFFLINE** to keep an MHTML copy in Canoe. The offline archive can be transferred to another Canoe phone over a mutually reachable LAN; ordinary web traffic and full web pages are not sent over LoRa.

The Android WebView uses the phone's regular internet connection for HTTP/HTTPS navigation. Google Safe Browsing remains enabled by the Android WebView default where supported. This initial build does not add tabs, extension support, or downloads.

## Native Canoe runtime adapter

The app-owned Venice.local home screen now exposes the shared Canoe Runtime Contract through a native host bridge. The bridge is attached only to that app-owned home page and removed before ordinary HTTP/HTTPS navigation or offline archive viewing. It is not exposed to arbitrary Internet pages.

The home page includes controls to request permission for:
- `network.discovery`: start, stop and list the explicitly advertised local HTTP/HTTPS DNS-SD services.
- `transport.udp`: start/stop the existing foreground UDP Canoe node and list recently seen Canoe peers.
- `device.identity`: read the locally persisted node ID (a local identifier, not authenticated identity).

Each capability has a separate in-app approval prompt. Grants last only for the current BrowserActivity session. UDP remains plaintext and unauthenticated.

The bridge does not claim LoRa or generic USB/serial support. `transport.lora` and device serial capabilities are not advertised until an actual local driver is installed. The hosted stateless page cannot call this private native bridge; it remains a portable web shell. Full contract and trust-boundary notes: [CANOE_NATIVE_HOST_ADAPTER_V1.md](../../docs/CANOE_NATIVE_HOST_ADAPTER_V1.md).
