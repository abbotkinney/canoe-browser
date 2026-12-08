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

- Open [vcf-wire-tests.html](vcf-wire-tests.html) in a modern browser to run the six local codec checks.
- The page loads [vcf-wire.js](vcf-wire.js), a dependency-free 13-byte frame encoder/decoder and VCF ANNOUNCE, empty-payload INQUIRE, and LOCATE TLV helpers.
- Canonical byte vectors are in [vcf-wire-test-vectors.json](vcf-wire-test-vectors.json).
- The normative intent for this experiment is described in [VCF_13_BYTE_WIRE_PROFILE_DRAFT_0.1.md](../docs/VCF_13_BYTE_WIRE_PROFILE_DRAFT_0.1.md).

The codec implements a draft only. The three VCF message-kind values are proposed and require capability negotiation; no live Chirp Bridge or other transport integration has been performed.
