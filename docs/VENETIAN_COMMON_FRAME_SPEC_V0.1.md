# Venetian Common Frame (VCF)
## Architecture specification — version 0.1 (proposal)

**Status:** architecture proposal recorded in Canoe Browser. Not yet a ratified wire protocol, implementation, or interoperability test.
**Scope:** shared, transport-neutral message semantics for projects that choose to implement the common frame. This document does not change or govern any other repository.

## 1. Purpose

VCF is deliberately small. Its job is to let unlike devices and applications exchange a common idea:

> Announce a point. Ask for its location only when needed. Follow the point in either direction. Move the actual content separately.

VCF is not a new internet, radio, browser, resolver, or transport. It is a minimal common envelope and a small set of exchange meanings that can be carried by serial links, radio adapters, WebRTC data channels, WebSockets, local networks, removable media, or later transports.

The protocol should be easy to implement in a small script, on a constrained device, or inside a larger application. Implementations may add capabilities, but must not change the meaning of existing core operations.

## 2. Core model: point first, location on inquiry

A **point** is a compact reference to something that may be available: a resource, a route, a peer, a location record, or another point. A point is not the resource itself and is not permission to retrieve it.

The exchange is intentionally split:

1. **ANNOUNCE** — “A point exists.” The locator may be omitted.
2. **INQUIRE** — “Give me the locator for that point.”
3. **LOCATE** — “Here is the locator/reference.”
4. **FETCH / DELIVER** — retrieve or deliver the referenced content over an available transport.

An announcement with no locator is valid. It is not a malformed message and does not mean the resource is at address zero.

### Empty locator rule

Use an explicit reserved empty value for the *locator field* (initial proposal: all-zero locator identifier within the selected profile). Do not remove the entire frame envelope. A receiver still needs to identify the message kind and correlate an inquiry.

An empty locator means **not disclosed in this announcement; inquiry may be possible**. It does not mean:
- a zero-length network address;
- permission to scan or guess destinations;
- a promise that the sender has the locator;
- proof that the referenced content exists.

The exact empty-value encoding must be fixed by the wire profile before independent implementations ship.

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

## 6. References, hashes, and trust

Keep these concepts separate:

- **Point ID:** identifies the point/exchange within its namespace.
- **Locator:** says where/how to ask for the referenced item.
- **Content digest:** verifies received bytes against an expected digest.
- **Identity/signature:** establishes which key or peer made a claim.
- **Capability/permission:** establishes whether the receiver may perform an action.

A short subject hash can be useful for compact matching, but a non-cryptographic 64-bit hash is not a security boundary. Where authenticity or content integrity matters, use a cryptographic digest and/or a signature under a defined profile. A pointer, hash, locator, or reachable endpoint is never authorization by itself.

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

The following must be decided by a later wire-profile revision and test vectors, not guessed in an application:
- exact empty-locator sentinel and whether it is represented in a hash field or a typed locator field;
- exact sequence/exchange-ID width and wraparound behavior;
- timestamp/expiry encoding and clock-skew policy;
- numeric operation IDs and registry allocation;
- compact forward/reverse flag encoding;
- cryptographic digest and signature profile;
- fragmentation and maximum frame sizes per transport.

**Design rule:** keep the common meaning tiny; put transport-specific complexity in adapters; add capabilities through stable registries; never break old meanings to add new features.
