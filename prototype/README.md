# VCF Local Simulator

**Status:** local interaction prototype; not a wire implementation or network service.

## Run

Open `prototype/vcf-simulator.html` directly in a modern browser. It uses only local HTML, CSS, and JavaScript and requires no package installation, server, or network access.

## What it demonstrates

1. Create a local point using a manually supplied 16-hex-character subject hash.
2. ANNOUNCE the point with locator state WITHHELD.
3. INQUIRE with an empty payload. The requested subject hash is in the conceptual fixed frame header.
4. LOCATE returns the locator in the payload, keyed by the same subject hash.
5. TRANSFER sends content separately, keyed by the same subject hash.
6. Follow explicit FORWARD and REVERSE point references in the local catalogue.

## Important limits

- The displayed frame is conceptual JSON for inspection; it is not a finalized binary serialization.
- The 16-hex-character value is a test subject identifier. This prototype does not choose the normative hash algorithm, namespace, canonicalization, or collision policy.
- There is no cryptographic authentication, signature, expiry, replay protection, or content-digest verification.
- There is no radio, WebRTC, WebSocket, internet, or multi-machine transport.
- Reverse traversal requires an explicitly registered reverse reference; the simulator never guesses one.

The prototype exists to validate the shared semantics before selecting a wire profile or connecting any transport.


## Binary wire-profile experiment

- Open [vcf-wire-tests.html](vcf-wire-tests.html) in a modern browser to run the thirteen local codec checks.
- The page loads [vcf-wire.js](vcf-wire.js), a dependency-free 13-byte frame encoder/decoder and VCF ANNOUNCE, empty-payload INQUIRE, LOCATE TLVs, capability advertisements, and status replies.
- Canonical byte vectors are in [vcf-wire-test-vectors.json](vcf-wire-test-vectors.json).
- The normative intent for this experiment is described in [VCF_13_BYTE_WIRE_PROFILE_DRAFT_0.2.md](../docs/VCF_13_BYTE_WIRE_PROFILE_DRAFT_0.1.md).

The codec implements a draft only. The five VCF message-kind values are proposed and require capability negotiation; no live Chirp Bridge or other transport integration has been performed.


## Capability and two-peer experiment

- Current wire proposal: [VCF 13-byte profile Draft 0.2](../docs/VCF_13_BYTE_WIRE_PROFILE_DRAFT_0.2.md).
- Open [vcf-peer-tests.html](vcf-peer-tests.html) to run the eight in-memory two-peer scenarios.
- [vcf-peer.js](vcf-peer.js) implements the deterministic local peer model: capability exchange, request handling, status responses, and reversed-route reply matching.
- [PEER-SIMULATION.md](PEER-SIMULATION.md) records the simulation boundary and the legacy-peer bootstrap limitation.
- Neither test page opens a socket or contacts a remote machine. The capability advertisement cannot discover legacy support on its own; trusted bootstrap/configuration is still required.


## V1 packet inspection and budget

Open [packet-inspector.html](packet-inspector.html) locally to paste a hexadecimal VCF frame, inspect its 13-byte header and payload length, and calculate packet-size budgets. The calculator estimates raw serialization time from a user-entered bitrate; it does not model radio PHY overhead or measure a live link.

See [VCF V1 Packet Budget and Measurement Plan](../docs/VCF_V1_PACKET_BUDGET_AND_MEASUREMENT.md) for formulas, examples, and a repeatable real-transport benchmark plan.


Run the dependency-free packet-inspector smoke checks from the repository root with `node prototype/packet-inspector-tests.js`. They exercise the inline parser and budget calculator with a minimal DOM shim; they are not browser compatibility or transport tests.


## Offline transport benchmark analyzer

Open [transport-benchmark.html](transport-benchmark.html) to analyze CSV TX/RX logs from a real experiment. It calculates unique-frame delivery ratio, delivered-payload goodput, retries, duplicate receives, missing sequences, and latency percentiles. It does not transmit packets. See the measurement-plan document for the CSV schema and clock-synchronization requirements.

Run its dependency-free smoke checks from the repository root with `node prototype/transport-benchmark-tests.js`.


## Two-machine UDP benchmark

Run the standard-library Python 3 tool from the repository root:

```sh
python3 prototype/udp-vcf-bench.py self-test
python3 prototype/udp-vcf-bench.py serve --bind 0.0.0.0 --port 39013 --count 100 --csv receiver.csv
python3 prototype/udp-vcf-bench.py send --target RECEIVER_LAN_IP --port 39013 --count 100 --payload-bytes 32 --interval-ms 10 --csv sender.csv
```

The receiver and sender commands run on separate machines. Replace `RECEIVER_LAN_IP` with the receiving machine's LAN address. This is an unauthenticated, plaintext test listener: use only an authorized test LAN, restrict the firewall, and do not expose it to the public internet. Kinds `0x7D` and `0x7E` are experimental harness-only values, not VCF registry assignments. Full runbook: [VCF V1 Packet Budget and Measurement Plan](../docs/VCF_V1_PACKET_BUDGET_AND_MEASUREMENT.md#two-machine-open-udp-benchmark).
