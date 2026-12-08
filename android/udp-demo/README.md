# Canoe Android UDP Demo

A minimal native Android proof-of-concept for plaintext VCF-framed UDP on a shared Wi-Fi LAN.

## What it does

- Opens a UDP listener on port 39013 (configurable).
- Broadcasts plaintext node-presence beacons on UDP port 39014.
- Discovers nearby Canoe peers on the same broadcast-capable LAN and lets you select a peer to fill its IP and data port.
- Sends test DATA frames to a manually entered peer LAN IP.
- Returns test ACK frames.
- Writes TX/RX/ACK CSV events to the app's private files directory.
- Shares the CSV contents through Android's share sheet for saving or sending to another device.
- Offers a 100-packet test and a 300-packet / five-minute test.
- Uses the existing 13-byte VCF header.

No encryption, TLS, DTLS, key exchange, WebRTC, cloud signaling, STUN or TURN is used. DATA/ACK kinds 0x7D and 0x7E are experimental benchmark-only values, not registered VCF kinds.

## First test

1. Build and install this app on two Android phones.
2. Connect both phones to the same Wi-Fi network.
3. Find the receiving phone's LAN IP in Android Wi-Fi network details.
4. On the receiver, tap START LISTENER.
5. On the sender, enter the receiver's LAN IP and tap SEND 100 TEST PACKETS.
6. Check the sender and receiver logs. Tap SHARE CSV RESULTS to export the sender's test log through Android's share sheet.
7. For the offline proof, leave both phones on the same Wi-Fi but disconnect the router's WAN/internet uplink. Repeat with RUN 5-MINUTE TEST.

Keep the app visible during this first proof. This demo uses an Activity-owned transport and does not yet promise background operation after the app is closed or the screen is locked.

## Build

Open this directory in Android Studio with JDK 17 and Android SDK 35 installed. Android Studio can generate the Gradle wrapper if one is not present. Then build the app debug variant and install it on both phones.

The repository does not currently include a Gradle wrapper. The Android Gradle build, unit tests, and debug APK packaging passed in GitHub Actions run [48162535247](https://github.com/abbotkinney/canoe-browser/actions/runs/48162535247). Physical-device validation is a separate step; do not infer it from CI.

## CSV

File: files/canoe-udp-events.csv in the app's private storage. Use SHARE CSV RESULTS in the app to pass the CSV contents to a compatible app (for example, save to Files or send to a computer). Events use:
event,seq,timestamp_ms,frame_bytes,payload_bytes,hop

The Android demo records elapsed realtime milliseconds. ACK RTT is calculated from sender-side elapsed realtime on the sender device; receiver one-way timing is not calculated.

## Limitations

- LAN discovery uses IPv4 UDP broadcast on port 39014; access points that block client-to-client traffic or broadcast packets may prevent discovery. Manual IP entry remains available as a fallback.
- Sender/receiver roles use source/destination labels 1 and 2 for the benchmark. Discovery node IDs are ephemeral per app process and are carried in the beacon payload, not in the 13-byte VCF frame header.
- UDP is best-effort: loss, duplication and reordering are possible.
- The five-minute test sends one packet per second and reports acknowledgements; it is a proof harness, not a reliable messaging protocol.
- It demonstrates operation without internet only when both devices retain a shared reachable Wi-Fi LAN.
- It does not make devices communicate across separate isolated networks or with Wi-Fi disabled.
