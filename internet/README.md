# Canoe Internet Link — RP13 Transport Profile (Experimental 0.1)

## Purpose

This folder is a Canoe-side integration target for RP13 on ordinary IP networks. It keeps the RP13 frame separate from its carriage. RP13 remains exactly 13 bytes; the Internet transport is a WebSocket binary message carried over TCP, optionally protected by TLS as WSS.

This is not a new RP13 wire format and does not change the RP13 repository. It is a transport adapter/demo that lets an Android browser on a LAN connect to a local relay and observe the exact binary frame.

## What is implemented

- Browser-side construction of a 13-byte RP13 frame for the documented mode 1 and mode 3 layouts.
- Binary WebSocket send/receive; no JSON envelope is placed around the frame.
- Python WebSocket lab relay validates 13-byte binary messages and supported mode nibbles, then echoes/broadcasts the original bytes unchanged.
- Browser UI reports payload length, hex bytes, sent/received count, and round-trip time.
- A clear status panel distinguishes WSS transport protection from RP13 end-to-end security.

## What is not implemented

- RP13E 19-byte encoding, cryptographic verification, key management, replay windows, anti-downgrade, or conformance. The current RP13E interoperability document reports these runtime categories as NOT RUN. Do not infer a secure 19-byte format from the number 19.
- Public-internet relay authentication, authorization, rate controls beyond a small lab guard, persistence, federation, NAT traversal, or production abuse protection.
- A gateway firewall or captive-portal integration.

## Android LAN quick start

1. Put the relay host and Android phone on the same trusted Wi-Fi/LAN.
2. On the relay host, install Python 3.11+ and the WebSocket dependency: `python -m pip install websockets`.
3. Run: `python server.py --host 0.0.0.0 --port 8765`.
4. Configure local DNS so `canoe.lan` resolves to the relay host's LAN address. Allow TCP port 8765 from the LAN.
5. Serve this folder over HTTP on the same LAN (any static file server). Open `http://canoe.lan:<web-port>/` on Android.
6. Leave the endpoint as `ws://canoe.lan:8765`, press Connect, Build frame, then Send binary frame. The relay broadcasts the unchanged 13 bytes to connected clients.

The web page is static and can be hosted separately from the relay. Browsers may block insecure WebSocket connections from an HTTPS page; use HTTP + WS on an isolated LAN for this lab, or HTTPS + WSS with a trusted certificate.

## Normal public internet

Use a TLS-terminating reverse proxy and expose WSS, not raw WS. The reverse proxy must enforce access control and connection limits before this relay is exposed. The relay itself is deliberately a lab echo/broadcast service and must not be published directly to the public internet. WSS protects the client-to-proxy connection; it does not add end-to-end authentication to RP13 frames.

## Frame contract

Each WebSocket binary message is exactly one RP13 frame (13 bytes). No text messages are accepted. The first byte's high nibble is the RP13 mode; this adapter accepts modes 1, 2, and 3. It does not reinterpret or rewrite the remaining bytes.

- Mode 1: absolute GPS keyframe, as specified in RP13 `SPEC.md`.
- Mode 2: reverse-pointer frame. Sender and receiver must use identical anchor tables. This demo transports it but does not resolve the anchor table.
- Mode 3: 80-pixel XOR scanline. Sender and receiver need the same baseline; packet loss requires resynchronization.

The WebSocket framing, TCP headers, IP headers, and TLS records are transport overhead outside the 13-byte RP13 frame. TCP is a reliable ordered byte stream; the application still sends one binary WebSocket message per RP13 frame.

## RP13 vs RP13E

The browser UI intentionally shows RP13E as pending. The RP13E repository's current `docs/INTEROPERABILITY.md` calls the authentication/replay/anti-downgrade and cross-runtime categories NOT RUN and says the binary envelope/runtime conformance is not demonstrated. Implementing a made-up 19-byte wrapper here would create a false interoperability claim. The next integration step is to consume RP13E's normative byte-level specification and golden vectors once the repo contains an executable reference codec and test vectors.

## Automated checks

Run `python -m unittest discover -s tests -v` from this folder. These tests cover basic constants and fixture validation only; the relay's async WebSocket behavior and Android browser path still need integration checks before production use.
