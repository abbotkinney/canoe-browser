# Venetian Common Frame (VCF)
## Architecture specification — version 0.1 (proposal)

**Status:** architecture proposal recorded in Canoe Browser. Not yet a ratified wire protocol, implementation, or interoperability test.
**Scope:** shared, transport-neutral message semantics for projects that choose to implement the common frame. This document does not change or govern any other repository.

## 1. Purpose

VCF is deliberately small. Its job is to let unlike devices and applications exchange a common idea:

> Announce a point. Ask for its location only when needed. Follow the point in either direction. Move the actual content separately.

VCF is not a new internet, radio, browser, resolver, or transport. It is a minimal common envelope and a small set of exchange meanings that can be carried by serial links, radio adapters, WebRTC data channels, WebSockets, local networks, removable media, or later transports.

The protocol should be easy to implement in a small script, on a constrained device, or inside a larger application. Implementations may add capabilities, but must not change the meaning of existing core operations.

## 2. Canonical terms and frame meaning

These terms have one meaning throughout this specification.

| Term | Canonical definition | Not the same as |
|---|---|---|
| **Frame** | The compact protocol envelope carried by a transport. It identifies the sender, recipient, message class, and subject being discussed. | The payload or the transport connection |
| **Source** | The frame-level sender identifier. | A content location |
| **Destination** | The frame-level intended recipient or routing destination. | The resource being requested |
| **Transport parameters** | Adapter-defined delivery metadata such as spreading-factor and bandwidth labels. | VCF operation semantics |
| **Subject hash** | The existing 64-bit header field that names the subject of this exchange: the point/resource/record being announced, requested, located, or transferred. | A locator, payload, authorization token, or cryptographic proof |
| **Operation / message kind** | The frame field that says what action is being performed (ANNOUNCE, INQUIRE, LOCATE, TRANSFER, etc.). | The subject hash |
| **Payload** | Optional bytes after the fixed frame header. It carries details that do not fit in the fixed header, such as a locator, extension, or content fragment. | The subject identity |
| **Point** | A referenceable item in a namespace, identified for this exchange by its subject hash. | The resource bytes themselves |
| **Locator** | A typed, bounded description of where/how to obtain or continue toward the point. | The subject hash |
| **Content** | The actual resource bytes delivered separately from the point announcement and locator exchange. | A pointer to those bytes |
| **Content digest** | A cryptographic digest computed over content bytes to verify integrity, when required by the selected profile. | The 64-bit subject hash |
| **Exchange ID** | A request/response correlation value used to match a reply to an inquiry when the transport can delay, reorder, or duplicate messages. | The subject hash |

### The subject-hash rule — the key simplification

The 64-bit **subject hash is already in the fixed frame header**. Use it as the compact lookup key in every message in one point exchange:

- ANNOUNCE carries the hash of the point being announced.
- INQUIRE repeats that same hash to ask for its locator.
- LOCATE repeats that same hash and carries the locator in its payload.
- TRANSFER repeats that same hash when the transfer is for that point.

This means an INQUIRE does **not** need to repeat the requested hash in its payload. The receiver reads the target directly from the frame header. A minimal inquiry can therefore have an empty payload.

The subject hash is a stable matching key within a defined namespace/profile. It is not a guarantee of global uniqueness. The profile must define the hash algorithm, input canonicalization, namespace/domain separation, and collision handling. If the existing 64-bit field is retained, collision handling must compare additional identity material or reject ambiguity; do not treat 64 bits as cryptographic security.

Do not overload the subject hash with the locator, exchange ID, content bytes, or permissions. A cryptographic content digest may be carried as a distinct typed value when integrity verification is needed.

## 2.1 The minimal point-first exchange

1. **ANNOUNCE** — “Point with subject hash H exists.” The locator may be withheld.
2. **INQUIRE** — “Give me the locator for subject hash H.” The same H is in the frame header; payload may be empty.
3. **LOCATE** — “Here is the locator for subject hash H.” The same H is in the frame header; the locator is in the payload.
4. **TRANSFER** — “Here are bytes associated with subject hash H.” The same H is in the frame header; content travels in the payload or a transport-specific data stream.

An announcement with a withheld locator is valid. The receiver can still address its inquiry because the subject hash is present in the fixed header.

### Empty locator rule

An empty or withheld locator is a property of the announcement's locator state, not an absent frame and not an empty subject hash. The point remains identifiable by subject hash H.

Use an explicit reserved representation for locator state (for example, a profile-defined WITHHELD state) when that state must be transmitted. Do not assume that an empty payload alone means “locator withheld”: an empty payload can also be valid for INQUIRE. The wire profile must define the exact encoding.

A withheld locator means **not disclosed in this announcement; inquiry may be possible**. It does not mean:
- a zero-length network address;
- a zero subject hash;
- permission to scan or guess destinations;
- a promise that the sender has the locator;
- proof that the referenced content exists.

## 3. Minimal operations

The semantic core has four operations. Implementations may map them to existing message-kind numbers through an adapter; numeric assignments are not frozen by this document.

| Operation | Meaning | Minimum behavior |
|---|---|---|
| ANNOUNCE | A point is available | Identify the point/event; locator may be empty |
| INQUIRE | Request the locator | Refer to the announced point and correlate the request |
| LOCATE | Return a locator | Return a bounded reference, not the content |
| TRANSFER | Move content or a requested object | Use a selected transport and verify the received bytes |

A receiver that does not understand an optional operation must ignore or safely reject it without misreading a known operation.

## 4. Forward and reverse pointing

Direction is a property of the *point traversal*, not a new transport.

- **FORWARD** follows the point toward its next referenced location, resource, or destination.
- **REVERSE** requests or follows the reciprocal point toward the prior location, source, or return path.
- **BIDIRECTIONAL** means both directions are explicitly available; it must not be inferred merely because a connection is open.

A reverse point is not necessarily the same as reversing source and destination bytes. It is a semantic request for the inverse/return reference. If no reverse reference exists, the peer returns “not available”; it must not invent one.

Forward and reverse operations must preserve the same point identity and exchange correlation. They must not create unbounded loops: implementations need a hop/visit limit or equivalent loop-detection rule when points can chain.

## 5. Correlation, numbering, and time

Every request/response exchange needs a correlation identity so delayed or reordered transports do not confuse replies.

The common semantics require:
- a sender-local sequence number or exchange ID;
- the message kind/operation;
- an expiry or freshness rule for announcements and locator responses;
- replay handling appropriate to the transport and trust profile.

The current Chirp 13-byte frame inspected during this architecture work contains source, destination, spreading-factor label, bandwidth label, a 64-bit subject hash, and message kind. It does **not** currently define a sequence number or timestamp in that fixed header. VCF therefore does not claim those fields already exist.

For compatibility, the first VCF profile should carry correlation and time in a small, explicitly versioned control extension or transport envelope. Do not silently reinterpret existing header bytes. The exact byte layout is reserved for a tested wire-profile revision.

## 6. Identity, location, integrity, and trust

Keep these concepts separate and use the terms consistently:

- **Subject hash (64-bit frame header):** compact lookup/matching key for the point being discussed. It is repeated unchanged across ANNOUNCE, INQUIRE, LOCATE, and TRANSFER for that point.
- **Point identity:** the logical identity represented by the subject hash within its declared namespace/profile. A profile must define canonicalization and collision handling.
- **Locator (payload or typed extension):** tells the receiver where/how to obtain or continue toward the point. It may be withheld in ANNOUNCE and returned in LOCATE.
- **Content:** the actual bytes, transferred separately. TRANSFER uses the subject hash to associate the bytes with the requested point.
- **Content digest:** an algorithm-labelled cryptographic digest of the actual bytes, used to detect corruption or substitution. It is distinct from the 64-bit subject hash.
- **Identity/signature:** establishes which key or peer made a claim, when the selected trust profile requires it.
- **Capability/permission:** establishes whether the receiver may perform an action.

A 64-bit subject hash is a compact index, not a security boundary and not necessarily a cryptographic content digest. If two different points collide, the namespace/profile must provide a disambiguator or return an explicit ambiguous result; implementations must not silently choose one. A pointer, subject hash, locator, reachable endpoint, or valid digest is never authorization by itself.

## 7. Binary tables and extensibility

VCF favors small numeric registries over repeated verbose labels on constrained links.

A table entry must have:
- a stable numeric ID within a named registry;
- a short human-readable name;
- a defined payload schema and maximum size;
- a version/compatibility rule;
- an explicit unknown-ID behavior.

Keep the core operations fixed and small. Put optional features into registered classes/adapters. Do not let an optional class redefine ANNOUNCE, INQUIRE, LOCATE, FORWARD, or REVERSE.

Registry updates must be additive where possible. IDs are never silently reassigned. A peer that does not support an optional class can still parse the common envelope and continue with operations it understands.

## 8. Transport independence

VCF defines message meaning, not radio physics or network reachability.

A transport adapter is responsible for framing, delivery, fragmentation, retransmission, MTU limits, connection setup, and transport-specific security. The VCF core must not assume that every transport supports the same packet size, timing, addressing, or duplex behavior.

A locator may describe a local object, radio-reachable peer, WebRTC peer/session, HTTP resource, content-addressed object, removable-media path, or another registered location type. The locator schema must identify its type; consumers must not guess.

No VCF operation may bypass a transport's access controls, network policy, or operator-granted capability.

## 9. Relationship to the projects

This is a shared architectural contract, not a repository merge.

- **Canoe Browser:** user-facing environment for navigating points, inspecting locators, viewing resources, and saving offline copies. This repository owns this specification copy and its browser integration.
- **Chirp Bridge:** one possible binary/transport implementation and a source of prior frame experiments. This document does not modify Chirp Bridge or assert that it already implements VCF.
- **Phonecian Oscar / Oscar-resolve:** optional reference-resolution and policy component. Resolution may validate a structured reference and decide OK / DEFER / REFUSE; it is not the transport and does not make a locator trustworthy by itself.
- **Venice Bridge and other projects:** may implement adapters later if they choose. No repository is changed or automatically enrolled by this document.

Each project remains independently buildable and governed. Shared conformance tests and versioned specifications provide interoperability; shared source code is not required.

## 10. Canoe Browser implementation boundary

Canoe should first implement a local point catalogue and a simulator for ANNOUNCE → INQUIRE → LOCATE → TRANSFER. This makes the interaction testable without radio hardware or a live peer network.

The browser should present:
- point identity and source;
- whether a locator is present or withheld;
- forward/reverse availability;
- locator type and freshness;
- whether content is local, missing, or retrieved;
- integrity and permission outcomes.

The browser must never treat a point announcement as a command to scan, connect, execute, or publish. Network actions require an enabled transport and applicable permission.

## 11. Conformance sequence

Before calling VCF interoperable, test at minimum:

1. empty-locator ANNOUNCE is accepted as valid;
2. INQUIRE matches the correct announcement even when messages are delayed or reordered;
3. LOCATE returns the matching point and exchange ID;
4. missing locator returns a defined “not available” result;
5. FORWARD and REVERSE traverse the intended references without loops;
6. expired and replayed announcements are handled according to policy;
7. unknown optional registry IDs do not corrupt known message parsing;
8. malformed lengths, oversized payloads, and invalid encodings fail safely;
9. content digest mismatch is detected after transfer;
10. no pointer or locator grants permission by itself.

## 12. Decisions deliberately left open

The existing 64-bit subject-hash field is the lookup key for this exchange; it is not an open question whether the requested hash belongs in the frame. The remaining wire-profile decisions are:

- exact algorithm and canonical input used to derive the 64-bit subject hash;
- namespace/domain separation and collision/disambiguation behavior;
- exact locator-state encoding (including WITHHELD versus PRESENT);
- exact sequence/exchange-ID width and wraparound behavior;
- timestamp/expiry encoding and clock-skew policy;
- numeric operation IDs and registry allocation;
- compact forward/reverse flag encoding;
- cryptographic content-digest and signature profiles;
- fragmentation and maximum frame sizes per transport.

**Design rule:** the frame header identifies who is speaking, to whom, about which subject, and what operation is requested. The payload carries the locator, extensions, or content when needed. Keep the common meaning tiny; put transport-specific complexity in adapters; add capabilities through stable registries; never break old meanings to add new features.


## 13. Wire-profile companion

The proposed byte-level experiment is documented separately in [VCF_13_BYTE_WIRE_PROFILE_DRAFT_0.2.md](VCF_13_BYTE_WIRE_PROFILE_DRAFT_0.1.md). It describes the 13-byte header layout observed in the Chirp Bridge compatibility reference, proposed VCF control message kinds, empty-payload INQUIRE, locator TLVs, capability advertisements, explicit status replies, and test vectors. The companion document is a draft and does not modify or ratify any other project's protocol.
