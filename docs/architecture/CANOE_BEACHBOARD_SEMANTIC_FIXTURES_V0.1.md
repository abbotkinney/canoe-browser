# Canoe ↔ BeachBoard Semantic Adapter Fixtures v0.1

**Status:** illustrative semantic fixtures for future adapter tests; not normative wire vectors and not executed.  
**Purpose:** catch identifier conflation and application/transport boundary errors before a concrete adapter is implemented.

## Fixture A — post resource and unrelated identifiers

Input:
- resource reference: `lweb:community.board/venice` (illustrative namespace only; LWeb has not yet ratified this syntax)
- VCF subject hash: `0x0123456789ABCDEF` (illustrative lookup key)
- BeachBoard mesh event ID: `0x00010203040506` (illustrative 56-bit event ID)
- event: Post { category: 1, created: 1800000000, handle: 1234, title: "Beach cleanup", body: "Meet by the pier." }

Expected:
- Canoe displays a post under the board resource.
- Resource reference, VCF subject hash and mesh event ID remain three distinct typed values.
- The BoardEvent payload is decoded by the BeachBoard codec, not by the VCF header parser.
- The post body is displayed as inert text.
- No identity or permission is inferred from the subject hash.

Failure conditions:
- Truncating the 64-bit subject hash to 56 bits and treating it as the mesh event ID.
- Replacing the event ID with the VCF subject hash.
- Treating the resource reference as permission to post.

## Fixture B — reply arrives before parent

Input:
- Reply event ID: `0x00010203040507`
- Reply target: post ID `0x00010203040506`
- Reply body: "I can bring bags."
- Parent Post event is not yet in the local feed.

Expected:
- BeachBoard projection retains the reply as pending/orphan.
- Canoe shows pending context or a neutral "parent not yet synced" state.
- When the parent arrives, the reply attaches to that post without changing either event ID.
- Re-delivery of the same event ID does not create a duplicate reply.

Failure conditions:
- Dropping the reply because the parent is absent.
- Rewriting the reply event ID when the parent arrives.
- Displaying the reply as an unrelated top-level post.

## Fixture C — legacy author state is not upgraded

Input:
- A valid legacy v1 BeachBoard event without the authenticated marker.
- The same event content is also represented in a separately signed event fixture whose signer is enrolled and whose signature verifies.

Expected:
- The legacy record is labelled legacy-unverified (or equivalent).
- The signed record may be labelled author-verified only after membership lookup and signature verification.
- Both remain public board content.
- Neither status implies encryption.

Failure conditions:
- Marking legacy event as authenticated because the body matches a signed event.
- Describing a signature as confidentiality.
- Treating a mesh source ID as an authenticated author.

## Fixture D — unknown operation and profile isolation

Input:
- An unknown VCF message kind.
- An unknown RP-13E action/profile value.
- A BeachBoard payload with an unknown event kind.

Expected:
- Each parser applies its own profile's unknown-value behavior.
- No parser falls through to a numerically adjacent operation in another namespace.
- The adapter returns an explicit unsupported/unknown result without mutating the feed.

Failure conditions:
- Reinterpreting an unknown VCF kind as a legacy RP-13 opcode.
- Treating an RP-13E profile ID as a BeachBoard event kind.
- Storing a malformed BoardEvent as a valid feed record.

## Fixture E — oversized application payload

Input:
- A valid BeachBoard event whose encoded payload is larger than a single transport frame can carry.
- A transport adapter with a bounded fragmentation capability.

Expected:
- BeachBoard event bytes remain unchanged.
- The transport adapter fragments/reassembles under its own versioned rules and bounded resource limits.
- Reassembly validates complete length and integrity before the event is passed to the BeachBoard decoder.
- The UI does not display partial content as a valid post.

Failure conditions:
- Assuming the 13-byte VCF header is the maximum application message size.
- Re-encoding BeachBoard fields into the VCF header.
- Accepting truncated fragments or unbounded reassembly.

## Fixture F — explicit write retry

Input:
- A user submits one Post with client idempotency token `client-op-0001`.
- The response is lost and Canoe retries with the same token.

Expected:
- Exactly one immutable BeachBoard event is created.
- The retry returns the same accepted event reference.
- A genuinely new user submission with a different idempotency token can create a distinct event.

Failure conditions:
- Duplicate posts created on retry.
- Reusing an idempotency token for a different command without a conflict response.
- Retrying a state-changing action without preserving the original operation identity.

## Execution status

All fixtures above are **NOT RUN**. They define expected semantic behavior for a future adapter test harness. They do not claim byte-level interoperability, runtime conformance, or production readiness.

Before implementation, replace illustrative resource references and IDs with canonical fixtures from the owning repositories, pin exact schema versions, and add exact encoded bytes from each profile's reference encoder.
