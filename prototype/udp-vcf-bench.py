#!/usr/bin/env python3
"""Experimental OPEN VCF-over-UDP benchmark. Python 3 standard library only.

This is a test adapter, not a ratified VCF message-kind assignment or production daemon.
Run only on a network you own or are authorized to test.
"""
import argparse
import csv
import socket
import struct
import sys
import threading
import time
from pathlib import Path

HEADER = struct.Struct("<BBBBQB")
HEADER_BYTES = HEADER.size
KIND_BENCH_DATA = 0x7D  # Experimental harness-only kind; not a VCF registry assignment.
KIND_BENCH_ACK = 0x7E   # Experimental harness-only kind; not a VCF registry assignment.
DATA_PREFIX = struct.Struct("!4sIQ")  # magic, sequence, sender monotonic_ns
ACK_PREFIX = struct.Struct("!4sIQ")   # magic, sequence, receiver monotonic_ns
DATA_MAGIC = b"CBT1"
ACK_MAGIC = b"ACK1"
SUBJECT_HASH = 0x43414E4F4542454E  # Stable test subject key: ASCII-ish "CANOEBEN".
CSV_FIELDS = ["event", "seq", "timestamp_ms", "frame_bytes", "payload_bytes", "hop"]


def encode_frame(source, destination, subject_hash, kind, payload):
    if not (0 <= source <= 255 and 0 <= destination <= 255 and 0 <= kind <= 255):
        raise ValueError("source, destination, and kind must be bytes")
    if not (0 <= subject_hash <= 0xFFFFFFFFFFFFFFFF):
        raise ValueError("subject hash must fit u64")
    return HEADER.pack(source, destination, 0, 0, subject_hash, kind) + payload


def decode_frame(frame):
    if len(frame) < HEADER_BYTES:
        raise ValueError("shorter than 13-byte VCF header")
    source, destination, sf, bw, subject_hash, kind = HEADER.unpack_from(frame)
    return {
        "source": source, "destination": destination,
        "spreading_factor": sf, "bandwidth": bw,
        "subject_hash": subject_hash, "kind": kind,
        "payload": frame[HEADER_BYTES:],
    }


def write_event(writer, event, seq, started_ns, frame_bytes, payload_bytes):
    writer.writerow({
        "event": event,
        "seq": seq,
        "timestamp_ms": round((time.monotonic_ns() - started_ns) / 1_000_000, 3),
        "frame_bytes": frame_bytes,
        "payload_bytes": payload_bytes,
        "hop": 0,
    })


def serve_socket(sock, count, csv_path, timeout_s=60):
    sock.settimeout(timeout_s)
    received = 0
    malformed = 0
    started = time.monotonic_ns()
    with open(csv_path, "w", newline="", encoding="utf-8") as handle:
        writer = csv.DictWriter(handle, fieldnames=CSV_FIELDS)
        writer.writeheader()
        while received < count:
            try:
                frame, peer = sock.recvfrom(65535)
            except socket.timeout:
                break
            try:
                parsed = decode_frame(frame)
                payload = parsed["payload"]
                if parsed["kind"] != KIND_BENCH_DATA or len(payload) < DATA_PREFIX.size:
                    raise ValueError("not a benchmark data frame")
                magic, seq, _sender_ns = DATA_PREFIX.unpack_from(payload)
                if magic != DATA_MAGIC:
                    raise ValueError("bad benchmark data magic")
                if parsed["destination"] != 2 or parsed["source"] != 1:
                    raise ValueError("unexpected source/destination labels")
                if parsed["subject_hash"] != SUBJECT_HASH:
                    raise ValueError("unexpected benchmark subject hash")
                body_bytes = len(payload) - DATA_PREFIX.size
                write_event(writer, "RX", seq, started, len(frame), body_bytes)
                handle.flush()
                ack_payload = ACK_PREFIX.pack(ACK_MAGIC, seq, time.monotonic_ns())
                ack = encode_frame(2, 1, SUBJECT_HASH, KIND_BENCH_ACK, ack_payload)
                sock.sendto(ack, peer)
                received += 1
            except (ValueError, struct.error):
                malformed += 1
    return received, malformed


def run_server(args):
    with socket.socket(socket.AF_INET, socket.SOCK_DGRAM) as sock:
        sock.bind((args.bind, args.port))
        actual = sock.getsockname()
        print(f"LISTENING {actual[0]}:{actual[1]}", flush=True)
        received, malformed = serve_socket(sock, args.count, args.csv, args.timeout)
    print(f"RESULT received={received} malformed={malformed} expected={args.count}")
    return 0 if received == args.count and malformed == 0 else 2


def run_client(args):
    if args.payload_bytes < 0 or args.payload_bytes + HEADER_BYTES + DATA_PREFIX.size > 65507:
        raise SystemExit("payload-bytes must be 0..65478 for one UDP datagram")
    source, destination = 1, 2
    body = bytes((i % 251 for i in range(args.payload_bytes)))
    pending = {}
    acked = set()
    malformed = 0
    started = time.monotonic_ns()
    with socket.socket(socket.AF_INET, socket.SOCK_DGRAM) as sock, open(args.csv, "w", newline="", encoding="utf-8") as handle:
        writer = csv.DictWriter(handle, fieldnames=CSV_FIELDS)
        writer.writeheader()
        target = (args.target, args.port)
        for seq in range(1, args.count + 1):
            sent_ns = time.monotonic_ns()
            payload = DATA_PREFIX.pack(DATA_MAGIC, seq, sent_ns) + body
            frame = encode_frame(source, destination, SUBJECT_HASH, KIND_BENCH_DATA, payload)
            pending[seq] = len(frame)
            write_event(writer, "TX", seq, started, len(frame), len(body))
            sock.sendto(frame, target)
            handle.flush()
            if args.interval_ms:
                time.sleep(args.interval_ms / 1000)
        deadline = time.monotonic() + args.ack_timeout
        sock.settimeout(0.1)
        while len(acked) < args.count and time.monotonic() < deadline:
            try:
                frame, _peer = sock.recvfrom(65535)
            except socket.timeout:
                continue
            try:
                parsed = decode_frame(frame)
                if parsed["kind"] != KIND_BENCH_ACK or parsed["source"] != 2 or parsed["destination"] != 1:
                    raise ValueError("unexpected ACK frame")
                if parsed["subject_hash"] != SUBJECT_HASH or len(parsed["payload"]) != ACK_PREFIX.size:
                    raise ValueError("invalid ACK metadata")
                magic, seq, _receiver_ns = ACK_PREFIX.unpack(parsed["payload"])
                if magic != ACK_MAGIC or seq not in pending:
                    raise ValueError("unknown ACK")
                if seq in acked:
                    write_event(writer, "ACK", seq, started, pending[seq], len(body))
                else:
                    acked.add(seq)
                    write_event(writer, "ACK", seq, started, pending[seq], len(body))
                handle.flush()
            except (ValueError, struct.error):
                malformed += 1
    missing = sorted(set(pending) - acked)
    print(f"RESULT sent={len(pending)} acked={len(acked)} missing={len(missing)} malformed_acks={malformed}")
    if missing:
        print("MISSING " + ",".join(map(str, missing)))
    return 0 if not missing and malformed == 0 else 2


def self_test():
    import tempfile
    with tempfile.TemporaryDirectory() as tmp:
        receiver_csv = str(Path(tmp) / "receiver.csv")
        with socket.socket(socket.AF_INET, socket.SOCK_DGRAM) as server:
            server.bind(("127.0.0.1", 0))
            port = server.getsockname()[1]
            result = {}
            thread = threading.Thread(
                target=lambda: result.setdefault("serve", serve_socket(server, 3, receiver_csv, 3)),
                daemon=True,
            )
            thread.start()
            with socket.socket(socket.AF_INET, socket.SOCK_DGRAM) as client:
                client.settimeout(2)
                for seq in range(1, 4):
                    payload = DATA_PREFIX.pack(DATA_MAGIC, seq, time.monotonic_ns()) + b"test"
                    client.sendto(encode_frame(1, 2, SUBJECT_HASH, KIND_BENCH_DATA, payload), ("127.0.0.1", port))
                acks = set()
                while len(acks) < 3:
                    packet, _ = client.recvfrom(2048)
                    decoded = decode_frame(packet)
                    magic, seq, _ = ACK_PREFIX.unpack(decoded["payload"])
                    assert decoded["kind"] == KIND_BENCH_ACK and magic == ACK_MAGIC
                    acks.add(seq)
            thread.join(timeout=4)
            assert not thread.is_alive(), "loopback receiver did not finish"
            assert acks == {1, 2, 3}
            assert result["serve"] == (3, 0)
            with open(receiver_csv, newline="", encoding="utf-8") as handle:
                rows = list(csv.DictReader(handle))
            assert len(rows) == 3 and all(row["event"] == "RX" for row in rows)
    print("UDP VCF loopback self-test passed (3/3 datagrams acknowledged).")


def main():
    parser = argparse.ArgumentParser(description="OPEN VCF-over-UDP two-machine benchmark (experimental)")
    sub = parser.add_subparsers(dest="command", required=True)
    server = sub.add_parser("serve", help="receive datagrams and return acknowledgements")
    server.add_argument("--bind", default="0.0.0.0")
    server.add_argument("--port", type=int, default=39013)
    server.add_argument("--count", type=int, default=100)
    server.add_argument("--timeout", type=float, default=60)
    server.add_argument("--csv", default="canoe-receiver.csv")
    client = sub.add_parser("send", help="send a finite datagram burst and collect ACKs")
    client.add_argument("--target", required=True)
    client.add_argument("--port", type=int, default=39013)
    client.add_argument("--count", type=int, default=100)
    client.add_argument("--payload-bytes", type=int, default=32)
    client.add_argument("--interval-ms", type=float, default=10)
    client.add_argument("--ack-timeout", type=float, default=10)
    client.add_argument("--csv", default="canoe-sender.csv")
    sub.add_parser("self-test", help="run a local UDP loopback test")
    args = parser.parse_args()
    if args.command == "serve":
        if args.count < 1 or not (1 <= args.port <= 65535) or args.timeout <= 0:
            parser.error("count, port, and timeout must be positive")
        return run_server(args)
    if args.command == "send":
        if args.count < 1 or not (1 <= args.port <= 65535) or args.interval_ms < 0 or args.ack_timeout <= 0:
            parser.error("count and port must be positive; interval must be nonnegative; ACK timeout must be positive")
        return run_client(args)
    self_test()
    return 0


if __name__ == "__main__":
    sys.exit(main())
