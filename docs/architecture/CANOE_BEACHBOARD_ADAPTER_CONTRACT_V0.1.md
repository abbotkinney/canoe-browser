# Canoe ↔ BeachBoard Adapter Contract v0.1

**Status:** proposed application interface; not implemented and not a wire protocol.  
**Owner:** Canoe owns the browser-facing contract; Venice Bridge owns BeachBoard event semantics and mesh delivery.

## Purpose

Expose BeachBoard as a first-class local/community resource in Canoe without making Canoe parse mesh frames or duplicate BeachBoard feed rules.

## Resource descriptor

A descriptor SHOULD expose:
- resource_ref: namespaced, versioned reference to the board resource;
- resource_kind: stable semantic kind, e.g. community.board;
- schema_version: BeachBoard event/feed contract version;
- display_name: untrusted display text;
- capabilities: read-feed, read-event, submit-post, submit-vote, submit-reply, resolve, each explicit;
- availability: local, peer-available, deferred, stale, unavailable;
- provenance: source peer/service and transport metadata, when available;
- integrity: verified, not-checked, failed, or unknown;
- author_authentication: verified, legacy-unverified, invalid, or unknown; this is not encryption;
- cursor: optional opaque feed cursor.

A resource reference is not a permission grant.

## Operations

| Operation | Request | Response |
|---|---|---|
| describe | resource_ref | descriptor, schema_version, capabilities, availability |
| read_feed | resource_ref, optional cursor and bounded page size | records, next_cursor, sync_state |
| read_event | resource_ref, event_ref | immutable event or structured not-found/deferred result |
| submit_event | resource_ref, typed command, client idempotency token | accepted event_ref or structured rejection |
| subscribe | resource_ref, optional cursor | update stream or poll handle |
| get_status | resource_ref | online/offline/deferred/stale/permission-denied and last-sync metadata |

This is a semantic API. Implementations may use in-process Rust, local HTTP, IPC or a future transport adapter. Those choices do not change event meaning.

## Event contract

Current event kinds remain Post, Vote, Reply and Resolve. Each event is immutable and has its own mesh event ID. A reply/vote/resolve references its target post using the BeachBoard target identifier. Do not replace those identifiers with a VCF subject hash.

The feed is a projection over events. It must preserve pending/orphan replies until their parent arrives, deduplicate by event identity, and aggregate votes according to BeachBoard's actor policy. Canoe displays the projection; it does not recreate it.

## Safety and correctness

- Treat title, body, handle and user-controlled fields as untrusted. Render as text or sanitized content; never execute supplied HTML/JS.
- Validate schema version, event kind, UTF-8, length limits and enum ranges at the adapter boundary.
- Keep mesh event ID, board target ID, resource reference and transport packet ID as distinct types.
- Distinguish event authorship verification from confidentiality. Public BeachBoard events remain public unless a separately specified application changes that scope.
- Surface legacy events as unverified rather than silently upgrading their trust state.
- Never label a digest match or 64-bit lookup hash as proof of identity.
- State-changing actions require explicit user interaction and capability checks.
- Submit retries must be idempotent. A retry must not create a second post/vote merely because a response was lost.
- Feed updates are eventually consistent across disconnected peers. Show pending sync rather than implying global immediacy.

## Initial implementation slices

1. Read-only descriptor and feed adapter.
2. Read one event and deep-link to a post/reply.
3. Subscribe/poll for new events and expose offline status.
4. Add post/reply submission with explicit confirmation and idempotency.
5. Add vote/resolve only after actor policy, moderation authority and audit requirements are specified.

## Explicit non-goals

- No browser-side mesh routing or gossip.
- No new BeachBoard event kinds.
- No new ledger writes for routine reads, votes or social activity.
- No encryption or private messaging added to BeachBoard.
- No changes to the 13-byte Canoe VCF header or RP-13/RP-13E.
- No change to Canoe PR #1 or #2.
