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


## L2 — Venice.local home directory

**Implemented in the Android browser shell:** HOME now opens an on-device Venice.local directory without making a network request. It exposes native actions for local HTTP/HTTPS discovery, saved/offline pages, receiving a page, and sharing a saved page. The directory is a local fallback and does not assume that a router, DNS server, gateway, or WAN connection exists.

**Not yet implemented:** a shared/hosted community catalogue, music index, profiles, service metadata aggregation, or a standardized catalogue feed. Those belong to a later layer and must remain optional. The directory currently routes to existing Canoe flows rather than pretending those future services already exist.


## L3 — Community catalogue contract

**Implemented:** defined the Venice.local Catalogue v1 JSON contract and a sample feed. Canoe's discovered-service picker now recognizes DNS-SD TXT metadata `venice=1` plus `catalog=/path`, labels the service as a Venice catalogue, and opens that advertised same-host path. The path is constrained to a single-rooted relative path; URL schemes and hostnames are never accepted from the TXT record. IPv6 zone separators are percent-escaped when forming the URL.

**Implemented:** the Android client fetches and parses the JSON into native catalogue cards after the user selects a publisher. The fetch is bounded to 256 KiB and 200 entries, redirects are disabled, and item links must remain on the publisher's scheme, host, and port. A separate shared parser/fetcher is covered by unit tests. No central server is assumed; multiple local publishers can coexist.

Reference contract: [VENICE_LOCAL_CATALOG_V1.md](VENICE_LOCAL_CATALOG_V1.md). Example: [examples/venice-catalog/index.json](../examples/venice-catalog/index.json).


## L3 native catalogue reader

**Implemented in Android:** when a user selects a discovered service advertising `venice=1` and a `catalog` path, Canoe fetches the JSON catalogue on a background thread and renders supported entries as native Android cards. It enforces the `venice.catalog.v1` schema, a 256 KiB response cap, a 200-item cap, bounded text fields, supported item types, and same-scheme/same-host/same-port URL validation. Redirects are disabled. Catalogue links open only HTTP(S) URLs that pass validation. The fetch is initiated only after the user selects the discovered publisher.

**Still future work:** catalogue caching/refresh, publisher management UI, signed publisher identity, multi-catalogue aggregation, audio playback integration, and a deployed community host. Discovery remains unauthenticated and local HTTP is plaintext; show it as an unverified LAN publisher.


## L4 — Multi-publisher local directory

**Implemented in the Android browser flow:** when discovery finds more than one Venice-aware publisher, the service picker offers **OPEN ALL N VENICE CATALOGUES**. Canoe fetches each publisher independently on a background thread, merges valid entries into one native list, namespaces item IDs with the publisher host, caps aggregation at 12 publishers and 500 displayed entries, and reports publishers that could not be reached. Individual publisher catalogues remain independently selectable. There is no central index, account, or internet dependency.

**Trust boundary:** each publisher remains an unverified LAN source. A failed publisher does not prevent other catalogues from loading. The aggregate view does not imply that publishers endorse one another, and entries are not auto-opened or auto-downloaded.

**Not yet implemented:** durable catalogue cache/refresh, user pinning/favorites, publisher identity verification, search/filter UI, and audio playback. Those are separate follow-on layers.


## L5 — Last-known-good catalogue cache

**Implemented:** every successfully fetched and validated catalogue is stored in Canoe's app-private files directory. On a later fetch failure, Canoe may display the last-known-good feed for that exact endpoint and marks the publisher as **CACHED**. Cache keys are SHA-256 hashes of the full endpoint; cached JSON is revalidated against the same schema, size, item-count, and same-origin URL rules before use. Cache files are atomically replaced where supported and retention is capped at 64 feeds.

**Boundaries:** cache contents are plaintext app-private files, not encrypted. Cache fallback does not make an unreachable publisher's live pages or media available; only the catalogue index is cached. Item links still require their target service to be reachable unless the user separately saved content offline. Canoe always attempts a fresh fetch before using cached data.

**Not yet implemented:** visible refresh controls, cache age/expiry policy, pin/favorites, search/filter, and cached page/media downloads.
