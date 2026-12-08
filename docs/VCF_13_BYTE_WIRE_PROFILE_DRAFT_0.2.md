# Venetian Common Frame — 13-byte Wire Profile Draft 0.2

**Status:** proposed profile and test vectors for implementation experiments. Adds capability exchange and explicit status replies. Not ratified; no claim of deployed interoperability.
**Repository scope:** Canoe Browser only. Chirp Bridge was inspected read-only as a compatibility reference; no files in that repository were changed.

## 1. Compatibility reference

The current Chirp Bridge cb-router source defines a 13-byte fixed header. Its companion UNIFIED_CODEBASE.md JavaScript implementation specifies this byte layout:

| Offset | Width | Field | Encoding |
|---:|---:|---|---|
| 0 | 1 | source | unsigned byte |
| 1 | 1 | destination | unsigned byte |
| 2 | 1 | spreading-factor label | unsigned byte |
| 3 | 1 | bandwidth label | unsigned byte |
| 4 | 8 | subject hash | unsigned 64-bit little-endian |
| 12 | 1 | message kind | unsigned byte |
| 13… | variable | payload | opaque bytes, profile-defined |

Fixed header size: **13 bytes**. Payload begins at offset 13. Rust BridgeHeader::SIZE confirms 13; the JavaScript pack/unpack implementation specifies the offsets and little-endian hash encoding.

Radio labels are transport metadata, not VCF semantics. For non-radio transports, implementations may set these bytes to agreed neutral values; they must not reinterpret them as VCF operation flags.

## 2. Subject-hash rule

The subject hash at offsets 4–11 is the subject key for the exchange. The sender MUST copy the exact same 64-bit value into ANNOUNCE, INQUIRE, LOCATE, and every TRANSFER frame for that subject.

- INQUIRE carries the requested hash in the header. Its payload is **zero bytes**.
- The hash is not copied into the payload.
- The receiver matches the request using source, destination, subject hash, and the VCF operation.
- The hash is an opaque 64-bit lookup key, not authentication and not a cryptographic integrity digest.
- A profile implementation MUST NOT recompute the hash independently for each message from that message's changing payload.
- The existing Chirp helper compute_subject_hash(src, dst, body) is FNV-1a 64 over source byte, destination byte, and body bytes. It is a helper for generating a compact value, not a suitable per-frame recomputation rule for VCF: VCF requires the subject key to remain unchanged across operations and routes. If a deployment derives a subject key from content, it MUST compute it once and retain/reuse it; use a separate cryptographic digest for integrity.

The profile does not claim 64-bit collision resistance. If a receiver has multiple distinct records for the same subject hash in the same namespace, it MUST report ambiguity rather than silently selecting one.

## 3. Message-kind assignments

Existing Chirp message kinds occupy 0x01–0x11. This draft proposes the next three values for VCF control operations:

| Value | Name | Meaning | Payload |
|---:|---|---|---|
| 0x12 | VCF_ANNOUNCE | Announce a point/subject | exactly 1 byte capability flags |
| 0x13 | VCF_INQUIRE | Ask for locator of subject hash in header | **empty** |
| 0x14 | VCF_LOCATE | Return locator and optional traversal references | typed TLV sequence |\n| 0x15 | VCF_CAPABILITIES | Advertise VCF profile support | exactly 14 bytes |\n| 0x16 | VCF_STATUS | Return a non-success outcome for an inquiry | exactly 1 byte |
| 0x04 | BLOB | Existing content-transfer frame | existing Chirp blob payload schema |
| 0x06 | BLOB_CHUNK | Existing chunk-transfer frame | existing Chirp chunk schema |

These are proposed values, not assigned upstream registry values. A VCF implementation MUST establish peer support before sending 0x12–0x14. VCF_CAPABILITIES (0x15) is the in-band advertisement used between peers already known or configured to understand this capability frame. It cannot magically discover support in a legacy peer: an older peer may silently discard 0x15. Therefore a deployment MUST use a trusted transport profile, configured peer capability, or another bootstrap mechanism before relying on this exchange. If an advertisement is not received, the sender MUST NOT send VCF control operations. A legacy implementation that does not recognize these values must discard the unknown frame safely. It must not reinterpret a VCF control frame as a legacy POINTER/WANT operation.

The VCF transfer operation is semantic: use the selected transport's content-transfer messages. In the Chirp adapter, BLOB/BLOB_CHUNK are candidate existing content carriers. A receiver associates them with the subject hash in the frame header. This draft does not redefine the existing Chirp blob payload.

## 4. Payload schemas

All multi-byte integers in this profile are little-endian. Lengths count value bytes only. Parsers MUST reject truncated fields, overflow, duplicate singleton TLVs, and lengths extending beyond the frame payload.

### 4.1 VCF_ANNOUNCE — one flags byte

| Bit | Name | Meaning when set |
|---:|---|---|
| 0 | LOCATOR_REQUESTABLE | Sender claims it can answer an INQUIRE for this subject |
| 1 | FORWARD_AVAILABLE | A forward reference is available |
| 2 | REVERSE_AVAILABLE | A reverse reference is available |
| 3–7 | reserved | MUST be zero |

The locator itself is deliberately withheld from ANNOUNCE. A flags byte of 0x01 means the point is announced and the sender says a locator can be requested. A zero flags byte means no locator or traversal capability is currently advertised; it does not invalidate the point.

### 4.2 VCF_INQUIRE — empty payload

Payload length MUST be exactly zero. The requested subject is the 64-bit hash in the fixed header. This is the core compact request: no duplicate hash and no locator bytes are sent.

For the first profile, at most one outstanding inquiry per (request source, request destination, subject_hash) tuple is permitted. The LOCATE response reverses the route bytes: its source MUST equal the inquiry destination and its destination MUST equal the inquiry source; the subject hash MUST be identical. The requester matches the response against that reversed route plus the hash. Retries are idempotent. If concurrent inquiries for the same tuple are needed, a future profile version must add an exchange identifier without changing the meaning of this empty-payload base request.

### 4.3 VCF_LOCATE — TLV sequence

Each TLV is:

| Field | Width | Encoding |
|---|---:|---|
| type | 1 byte | unsigned |
| length | 2 bytes | unsigned little-endian |
| value | length bytes | opaque, defined by type |

Defined TLV types:

| Type | Name | Value |
|---:|---|---|
| 0x01 | LOCATOR | first byte is locator-type ID; remaining bytes are locator value |
| 0x02 | FORWARD_SUBJECT | exactly 8 bytes: next subject hash, little-endian |
| 0x03 | REVERSE_SUBJECT | exactly 8 bytes: previous/return subject hash, little-endian |

Rules:
- LOCATOR MUST appear exactly once in a successful VCF_LOCATE response.
- FORWARD_SUBJECT and REVERSE_SUBJECT are optional and may each appear at most once.
- Unknown TLV types MUST be skipped by length; malformed lengths MUST reject the entire response.
- An unavailable locator is not represented by an empty LOCATOR value. Return VCF_STATUS (0x16) instead; do not invent an address. See section 4.4.
- A reverse reference is explicit. Receivers MUST NOT infer it by swapping source and destination.
- Subject hashes inside FORWARD_SUBJECT and REVERSE_SUBJECT are 8-byte little-endian values and refer to other points, not locators.

Locator-type IDs are profile registry values and are intentionally not assigned in this draft. Implementations must not guess locator syntax from the bytes.


### 4.4 VCF_CAPABILITIES and VCF_STATUS

**VCF_CAPABILITIES (0x15)** is a symmetric advertisement. Both peers send one advertisement and receive the other before either sends VCF_ANNOUNCE, VCF_INQUIRE, VCF_LOCATE, or VCF_STATUS. The capability frame uses subject_hash=0 because it applies to the peer session, not an individual subject. Its payload is exactly 14 bytes:

| Offset in payload | Width | Field | Encoding |
|---:|---:|---|---|
| 0–3 | 4 | magic | ASCII `VCF1` |
| 4 | 1 | major | unsigned byte; this draft is 1 |
| 5 | 1 | minor | unsigned byte; this draft is 0 |
| 6–9 | 4 | feature bits | unsigned 32-bit little-endian |
| 10–11 | 2 | max payload | unsigned 16-bit little-endian |
| 12–13 | 2 | supported-kind bitmap | unsigned 16-bit little-endian |

Feature bits in this draft: bit 0 LOCATOR, bit 1 TRAVERSAL, bit 2 CONTENT_TRANSFER. Other bits are reserved for future use and ignored by older minor-version implementations. The supported-kind bitmap maps bit 0 to 0x12, bit 1 to 0x13, bit 2 to 0x14, bit 3 to 0x15, and bit 4 to 0x16. Bits 5–15 are reserved. A peer MUST NOT consider VCF control enabled until it has sent its own capabilities and received a valid advertisement from the remote peer with the same major version and support for the required control kinds (0x12, 0x13, 0x14, and 0x16). The usable feature set, kind set, and payload limit are the intersection/minimum of the two advertisements. Retransmission is idempotent.

This exchange is not a secure identity proof, authorization grant, or cryptographic negotiation. Authentication and trust must come from the selected transport/security profile. In particular, because an unknown-kind legacy peer can discard 0x15 without replying, capability exchange MUST NOT be treated as a universal legacy-peer discovery mechanism. Until a trusted bootstrap establishes that the remote understands VCF_CAPABILITIES, do not send VCF control operations.

**VCF_STATUS (0x16)** is a one-byte response used when an inquiry cannot produce a successful LOCATE. Defined status values:

| Value | Name | Meaning |
|---:|---|---|
| 0x01 | NOT_AVAILABLE | No record for this subject is currently available |
| 0x02 | AMBIGUOUS | More than one distinct record maps to this subject key |
| 0x03 | UNSUPPORTED | The requested operation or locator form is not supported |

The status response MUST reverse the inquiry's source/destination bytes and retain the exact same subject hash, just like LOCATE. Its payload MUST be exactly one byte. Unknown status values and malformed lengths MUST be rejected. A status response is not a successful locator response and MUST NOT contain a LOCATOR TLV. NOT_AVAILABLE is distinct from timeout: it is an explicit answer from a peer; timeout means no valid answer was received within the transport profile's deadline.

### 4.5 Content transfer

Content is transferred after locator resolution, using a selected transport. In the Chirp adapter, existing BLOB (0x04) and BLOB_CHUNK (0x06) are candidate carriers. Every transfer frame MUST retain the same subject hash in its header. Content integrity MUST be checked with a cryptographic digest supplied by a higher-level content manifest or transport profile; the 64-bit subject hash is not that digest.

## 5. Header validation and framing

- A frame shorter than 13 bytes is invalid.
- The payload is every byte after offset 12.
- The subject hash is read/written as unsigned 64-bit little-endian.
- Source, destination, spreading-factor label, bandwidth label, and message kind are single unsigned bytes.
- COBS is an adapter framing option for serial links, not part of the VCF logical message. For COBS serial transport, delimiter and framing behavior follow the adapter's COBS profile.
- This profile adds no checksum, encryption, authentication, or reliability layer. Those are responsibilities of the selected transport/security profile.
- A parser MUST reject unknown VCF versions/operations it cannot safely handle, and MUST preserve the distinction between unknown operations and malformed frames.


## 5.1 Security profile architecture

Security profiles are specified separately in [VCF Security Profiles Draft 0.1](VCF_SECURITY_PROFILES_DRAFT_0.1.md). The design principle is **OPEN by default, PRIVATE by opt-in, and protected SOS with no silent downgrade**. This is a documentation proposal, not implemented cryptography.

The security-profile design does not change the 13-byte header, subject-hash semantics, or message-kind assignments. OPEN traffic requires no key exchange or identity enrollment and must be treated as observable. PRIVATE is an explicit protected lane; negotiation failure must not silently downgrade it to OPEN. SOS is a protected emergency class and must fail closed if its required protection cannot be established. A separately consented unencrypted distress beacon, if ever specified, is a distinct class rather than a downgrade.

Transport checksums may detect accidental corruption but do not provide cryptographic authenticity or tamper resistance. The subject hash is not a cryptographic digest or key. Routing metadata may remain visible even when a payload is encrypted. The current VCF_CAPABILITIES frame is not authenticated crypto negotiation. See the security draft for profile fields, key lifecycle, anti-replay, metadata exposure, UX, and ratification requirements.

## 6. Canonical test vectors

All values below are hexadecimal. The common header prefix for vectors A–C is source=01, destination=02, spreading-factor label=07, bandwidth label=01, subject hash=0x0123456789ABCDEF encoded little-endian as EF CD AB 89 67 45 23 01.

### Vector A — announce, locator requestable, forward and reverse available

Message kind=12; payload flags=07.

01 02 07 01 EF CD AB 89 67 45 23 01 12 07

Expected: 14 bytes total; subject hash decodes to 0x0123456789ABCDEF.

### Vector B — inquire, empty payload

Message kind=13; payload length=0.

01 02 07 01 EF CD AB 89 67 45 23 01 13

Expected: exactly 13 bytes total. The requested subject is fully identified by bytes 4–11. No hash is present in the payload because there is no payload.

### Vector C — locate with locator and forward/reverse references

Message kind=14.

- LOCATOR TLV: type=01, length=0005, value=01 61 62 63 64 (locator type 01, locator bytes "abcd")
- FORWARD_SUBJECT TLV: type=02, length=0800, value=10 00 00 00 00 00 00 00
- REVERSE_SUBJECT TLV: type=03, length=0800, value=20 00 00 00 00 00 00 00

Payload:
01 05 00 01 61 62 63 64 02 08 00 10 00 00 00 00 00 00 00 03 08 00 20 00 00 00 00 00 00 00

Full frame:
01 02 07 01 EF CD AB 89 67 45 23 01 14 01 05 00 01 61 62 63 64 02 08 00 10 00 00 00 00 00 00 00 03 08 00 20 00 00 00 00 00 00 00

Expected: locator value "abcd"; forward subject hash 0x10; reverse subject hash 0x20.

### Vector D — content frame association

A content frame using existing BLOB kind has kind byte 04 and MUST retain subject hash bytes EF CD AB 89 67 45 23 01. The remaining payload is interpreted by the selected blob-transfer schema, not by the VCF control TLV parser.

### Vector E — capability advertisement

Header source=01, destination=02, neutral radio labels=00/00, subject_hash=0, message kind=15. Payload is VCF1, major=01, minor=00, features=00000007, max_payload=0200 (512), supported-kind bitmap=001F.

01 02 00 00 00 00 00 00 00 00 00 00 15 56 43 46 31 01 00 07 00 00 00 00 02 1F 00

Expected: 27 bytes total; capability payload is exactly 14 bytes.

### Vector F — NOT_AVAILABLE status response

Response source=02, destination=01 (reversed from the request), neutral radio labels=00/00, subject_hash=0x0123456789ABCDEF, message kind=16, status payload=01.

02 01 00 00 EF CD AB 89 67 45 23 01 16 01

Expected: 14 bytes total; status decodes to NOT_AVAILABLE and the subject hash is unchanged.

## 7. Open issues before ratification

1. Confirm all five proposed VCF message-kind values (0x12–0x16) against all deployed Chirp versions and any external registry.
2. Assign locator-type IDs and define at least one canonical local/content-addressed locator.
3. Define an explicit NOT_AVAILABLE response and bounded timeout behavior.
4. Define capability negotiation for peers that do not know VCF_ANNOUNCE/INQUIRE/LOCATE.
5. Define the namespace and stable subject-key derivation policy; retain the same key across every message in an exchange.
6. Define cryptographic content digest and optional signature profiles.
7. Define transport-specific maximum payloads, fragmentation, retransmission, and expiry.
8. Ratify security profiles, protected-envelope encoding, authenticated negotiation, key lifecycle, and SOS policy as specified in VCF_SECURITY_PROFILES_DRAFT_0.1.md.

**Core invariant:** the frame header carries the requested subject hash. INQUIRE has no payload. LOCATE carries the locator. TRANSFER carries the content. The same subject hash ties all four stages together.


## Security profile references

The open-by-default security architecture is described in [VCF Security Profiles Draft 0.1](VCF_SECURITY_PROFILES_DRAFT_0.1.md). The concrete optional PRIVATE envelope proposal is [VCF PRIVATE HPKE Profile Draft 0.1](VCF_PRIVATE_HPKE_PROFILE_DRAFT_0.1.md), with a deterministic profile-binding fixture and policy cases in [the test-vector JSON](../prototype/vcf-private-hpke-test-vectors-draft-0.1.json). Neither document changes the fixed header or allocates new message kinds. No cryptographic runtime implementation is claimed.
