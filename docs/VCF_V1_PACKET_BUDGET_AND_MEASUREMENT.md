# VCF V1 Packet Budget and Measurement Plan

**Status:** engineering baseline for the OPEN/plaintext V1 transport. Estimates are arithmetic, not measured radio or network performance.

## Fixed cost

Every VCF frame begins with the existing **13-byte fixed header**:

| Field | Bytes |
|---|---:|
| Source | 1 |
| Destination | 1 |
| Spreading-factor label | 1 |
| Bandwidth label | 1 |
| Subject hash | 8 |
| Message kind | 1 |
| **Total header** | **13** |

V1 application payload begins immediately after byte 12. No encryption envelope or mandatory security metadata is part of this baseline.

## Frame budget examples

| Total frame limit | Maximum application payload |
|---:|---:|
| 32 bytes | 19 bytes |
| 64 bytes | 51 bytes |
| 128 bytes | 115 bytes |
| 255 bytes | 242 bytes |
| 256 bytes | 243 bytes |
| 512 bytes | 499 bytes |
| 1,024 bytes | 1,011 bytes |

Formula: `maximum_payload = maximum_total_frame_size - 13`.

| Application payload | Total VCF frame | Header share | Payload efficiency |
|---:|---:|---:|---:|
| 10 bytes | 23 bytes | 56.5% | 43.5% |
| 20 bytes | 33 bytes | 39.4% | 60.6% |
| 50 bytes | 63 bytes | 20.6% | 79.4% |
| 100 bytes | 113 bytes | 11.5% | 88.5% |
| 200 bytes | 213 bytes | 6.1% | 93.9% |

Payload efficiency is application payload divided by total VCF frame bytes. It does not include lower-layer overhead.

## Raw serialization estimate

For a link with a stated raw bit rate:

`serialization_seconds = (frame_bytes × 8) / raw_bit_rate_bits_per_second`

Example at 9,600 bit/s:
- 33-byte frame: 27.5 ms raw serialization.
- 63-byte frame: 52.5 ms raw serialization.
- 113-byte frame: 94.2 ms raw serialization.

These are not radio airtime or application latency predictions. Actual transports add framing, preambles, coding, contention, acknowledgements, retransmissions, queueing, and possibly relay delays. Some radios also have payload caps and data-rate behavior that cannot be represented by a single bitrate.

## Local packet inspector

Open [packet-inspector.html](../prototype/packet-inspector.html) in a modern browser. It:
- parses pasted VCF hex and validates the minimum 13-byte header;
- displays each header field, subject hash, kind, and payload length;
- calculates maximum payload from a user-entered total-frame limit;
- compares payload efficiency and raw serialization estimates for selected payload sizes;
- runs entirely locally and does not open a socket or transmit data.

## Measurement plan before real throughput claims

1. **Transport envelope:** document actual maximum frame size, framing bytes, MTU, and payload limits for each adapter.
2. **Baseline packet:** send fixed-size OPEN frames at several payload sizes; record sender/receiver byte counts and timestamps.
3. **Delivery:** measure received, missing, duplicate, malformed, and out-of-order frames.
4. **Latency:** record enqueue, transmit, receive, and application-delivery timestamps separately.
5. **Congestion:** repeat at increasing offered loads; measure queue depth, drops, and useful delivered bytes.
6. **Forwarding:** measure per-hop bytes, hop count, retries, and end-to-end delivery.
7. **Power:** where relevant, measure device current/energy per delivered application byte.

Report at minimum:
- raw bytes transmitted;
- VCF bytes received;
- useful application payload bytes delivered;
- goodput = useful delivered payload bits / elapsed seconds;
- delivery ratio = unique valid frames received / unique frames sent;
- median and p95 latency;
- retries, duplicates, malformed frames, and queue drops.

Keep the theoretical calculator and measured results clearly separated. No transport is considered benchmarked until tests run over that actual transport with repeatable logs.


## Offline benchmark log analyzer

Open [transport-benchmark.html](../prototype/transport-benchmark.html) locally to analyze CSV event logs from a real transport experiment. It reports unique frames sent/received, delivery ratio, delivered-payload goodput, transmitted frame bytes, retries, duplicate receives, missing/unmatched sequences, and median/p95 one-way latency.

CSV header:

```csv
event,seq,timestamp_ms,frame_bytes,payload_bytes,hop
```

- `event`: `TX` or `RX`.
- `seq`: stable sequence number for the same logical frame at sender and receiver.
- `timestamp_ms`: event timestamp in milliseconds. TX and RX clocks must be synchronized or calibrated before interpreting one-way latency.
- `frame_bytes`: observed complete frame size at that measurement point.
- `payload_bytes`: application payload bytes associated with the frame.
- `hop`: optional hop index/observation field; the initial analyzer does not calculate per-hop delay.

The analyzer counts repeated TX rows as retries and repeated RX rows as duplicates. Goodput counts each successfully received sequence once. This initial model is end-to-end and assumes one TX stream and one RX observation point; it is not yet a multi-relay trace analyzer.

Run the dependency-free smoke checks from the repository root:

- `node prototype/packet-inspector-tests.js`
- `node prototype/transport-benchmark-tests.js`

These tests are committed for repeatability. They have not been executed in this work session.


## Two-machine OPEN UDP benchmark

The experimental [UDP VCF benchmark](../prototype/udp-vcf-bench.py) is a standard-library-only Python 3 test adapter. It sends real UDP datagrams containing the 13-byte VCF header and a small benchmark payload. It uses harness-only experimental message kinds `0x7D` (data) and `0x7E` (ACK); these are **not** VCF registry assignments and must not be treated as production message kinds.

Run the local loopback self-test first:

```sh
python3 prototype/udp-vcf-bench.py self-test
```

On machine B (receiver), on a network you own or are authorized to test:

```sh
python3 prototype/udp-vcf-bench.py serve --bind 0.0.0.0 --port 39013 --count 100 --csv receiver.csv
```

On machine A (sender), substitute machine B's LAN IP:

```sh
python3 prototype/udp-vcf-bench.py send --target 192.168.1.50 --port 39013 --count 100 --payload-bytes 32 --interval-ms 10 --csv sender.csv
```

The receiver prints its listening address. Allow inbound UDP port 39013 only on the test LAN and only for the duration of the experiment. Do not expose this unauthenticated benchmark listener to the public internet. Source/destination header bytes are test labels, not identity or access control. The data is plaintext and contains no secrets.

The sender CSV records TX and ACK events using one local monotonic clock, so the analyzer can report ACK round-trip time without requiring synchronized machine clocks. The receiver CSV independently records RX observations using the receiver's clock. Merge the receiver rows with sender rows only if you want a combined event view; do not interpret receiver timestamps as one-way latency unless clocks are synchronized. ACK means the receiver parsed the test frame and sent an acknowledgement, not that an application stored or displayed the payload.

The 16-byte benchmark prefix (magic, sequence, sender monotonic timestamp) is measurement overhead inside the application payload. The `payload_bytes` CSV field counts only the user-selected test body, not that prefix. The ACK packet is a separate VCF frame. No retransmissions are performed in this first version: missing ACKs remain visible as loss/timeout observations.

The UDP loopback self-test verifies the sender/receiver/ACK path on one host. It does not prove cross-device connectivity, radio behavior, internet traversal, or performance. Actual two-machine results must be collected from the sender and receiver CSVs.
