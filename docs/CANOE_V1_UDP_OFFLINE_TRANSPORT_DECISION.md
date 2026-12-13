# Canoe V1: UDP-Based VCF Offline Transport

Status: architecture decision for implementation
Date: 2026-12-08
Branch: `feature/vcf-udp-offline-transport`

## Decision

Canoe V1 uses the Venetian Common Frame (VCF) over raw UDP datagrams as its primary transport. It does not use WebRTC as the transport foundation.

V1 transport is plaintext. Do not add encryption, DTLS, TLS, key exchange, cryptographic identity enrollment, or mandatory cryptographic handshakes to this transport. This is an explicit product decision, not an omitted implementation detail.

The existing 13-byte VCF header and current message-kind assignments remain the application framing layer. UDP supplies datagram delivery between IP endpoints. IP addresses and UDP ports are transport addressing, not VCF identity.

## User experience

1. Install Canoe and open it while internet is available.
2. Canoe downloads/installs the complete offline-capable application and protocol assets.
3. Canoe starts its local UDP transport service and enables local peer discovery.
4. When internet access disappears, the application remains usable.
5. Devices can communicate if they share a reachable local network or another supported IP path. No cloud service is required for communication on that local path.

A prior online connection cannot guarantee future reachability. If two devices are on different isolated networks, or have no common radio/network path, UDP cannot bridge that gap by itself. NAT traversal across the public internet may require coordination and relay infrastructure; it is not part of the first offline LAN proof.

## Layers

- Application/UI: offline-cached Canoe interface.
- VCF: 13-byte frame header, message kinds, payload schemas.
- UDP adapter: sends and receives VCF frames as datagrams.
- IP/link: Wi-Fi or Ethernet initially; additional transports can later expose an IP-like path or a separate VCF adapter.
- Discovery: local subnet broadcast and/or multicast, plus mDNS where supported. Discovery is best-effort and must not be mistaken for authentication.

## Plaintext and observability

- VCF payloads are plaintext.
- No encryption or cryptographic handshake is performed.
- Packet headers, payloads, IP endpoints, sizes, timing and traffic patterns may be observable on the local network.
- UDP/IP checksums detect some accidental corruption; they do not authenticate a sender, prevent deliberate modification, or provide confidentiality.
- Source/destination labels in the VCF header are routing labels only, not proof of identity or authorization.

## First implementation target

Prove two physical devices on the same Wi-Fi LAN can communicate with internet access disabled:

1. Both devices have Canoe installed and its offline assets cached.
2. Start the UDP receiver on one device.
3. Discover the receiver locally (or enter its LAN IP and port for the first test).
4. Send numbered VCF test datagrams from the other device.
5. Return test ACK datagrams.
6. Record TX, RX and ACK CSV telemetry.
7. Disconnect the router's WAN/internet uplink while leaving the LAN and Wi-Fi running.
8. Repeat the exchange for at least five minutes.

This proves offline-from-internet local transport. It does not prove communication when Wi-Fi itself is unavailable.

## Datagram and reliability rules

- Preserve the existing 13-byte VCF header.
- Keep the first test payload small (target at most 1,200 bytes for the complete UDP payload, including the VCF header) to reduce IP fragmentation risk on common paths.
- Do not assume UDP is reliable, ordered, or duplicate-free.
- The initial benchmark may use experimental test-only DATA and ACK message kinds already documented by the harness; these are not upstream VCF registry assignments.
- For a product transport, define explicit sequence numbers, acknowledgements, duplicate suppression, retry limits, expiry, and congestion/backoff behavior before claiming reliable delivery.
- Do not add retransmission blindly: it can amplify congestion. Measure loss and RTT first.
- Preserve the distinction between sender-side ACK round-trip time and receiver-side one-way timing. One-way latency requires synchronized endpoint clocks.

## Browser and platform constraint

A normal browser page cannot open arbitrary raw UDP sockets. A browser-only Canoe prototype therefore cannot implement this transport by itself.

The production shape should be a native Canoe app or a small local companion/daemon that owns UDP sockets. The browser UI can communicate with that local service through a narrowly scoped local interface. The UI and protocol assets must be cached for offline use. Android implementation must use Android networking APIs and request the appropriate permissions.

## Current repository assets

- `prototype/udp-vcf-bench.py`: Python standard-library UDP sender/receiver benchmark and loopback self-test.
- `prototype/transport-benchmark.html`: offline CSV analyzer for TX/RX/ACK telemetry.
- `docs/VCF_V1_PACKET_BUDGET_AND_MEASUREMENT.md`: packet budget and measurement notes.

The Python harness is a development/desktop test tool, not yet the Android transport service. A successful loopback self-test proves only same-machine UDP behavior. A two-device LAN test is still required.

## Acceptance criteria

- [ ] Two physical devices exchange VCF-framed UDP datagrams over the same Wi-Fi LAN.
- [ ] The exchange continues with the WAN/internet uplink disconnected.
- [ ] No cloud signaling, STUN, TURN, WebRTC, TLS, DTLS, encryption, or key exchange is required for this LAN test.
- [ ] TX/RX/ACK CSVs are captured and analyzed.
- [ ] Five-minute run reports sent, received, acknowledged, loss, duplicates, RTT and throughput.
- [ ] Offline application launch succeeds after force-stop/relaunch with internet disabled.
- [ ] Limitations are stated accurately: no guarantee across isolated networks or without a shared reachable transport.

## Explicitly out of scope for this milestone

- Internet-wide peer connectivity without a shared reachable path.
- Automatic Wi-Fi Direct/Bluetooth transport selection.
- Public relay deployment.
- Browser-only raw UDP.
- Encryption or privacy profiles.
- Claiming a live multi-machine network before the physical-device acceptance test passes.
