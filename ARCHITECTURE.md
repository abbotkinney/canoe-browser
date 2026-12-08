# Canoe Browser — Architecture

## System boundary

Canoe Browser is the application that a person uses. Oscar-resolve is an optional reference-resolution component. Neither project should claim the other's capabilities.

```text
Person
  |
  v
Canoe Browser UI
  |-- Navigation controller (URL / local file / structured reference)
  |-- Content viewer (safe rendering and download presentation)
  |-- Workspace state (tabs, history, bookmarks)
  |-- Offline library (explicitly saved resources and metadata)
  |-- Network transport (separate, permissioned; not implemented yet)
  |
  +---- Resolver adapter (narrow interface; not implemented yet)
             |
             v
       Oscar-resolve
       - parse structured references
       - enforce capabilities and budgets
       - verify registered local table/object digests
       - return OK / DEFER / REFUSE
```

## Critical distinction

A browser answers: **How does a person navigate to, view, and manage content?**

A resolver answers: **Given this structured reference, may this bounded resource be located and returned under the available registry, capability, and budget rules?**

Resolution is one operation a browser can use. It is not the whole browsing process.

Oscar-resolve currently handles local registered tables, rows, objects, and descriptive routes. Its route records do not perform network connections. Its digest verification checks content integrity against an expected digest, not who published the content. Human approval is a one-shot policy gate; the model cannot approve.

## Initial implementation sequence

### Phase 0 — Product boundary (this commit)
- Establish Canoe Browser as an offline-first browser project.
- Document the separate resolver boundary.
- Explicitly mark unimplemented features as unimplemented.

### Phase 1 — Browser shell
- Address/navigation input with target classification.
- Back, forward, reload, and a simple workspace/tab model.
- Reader/viewer surface with clear loading, unavailable, and error states.
- No claim of a full browser engine until HTML/CSS/JavaScript rendering is actually implemented.

### Phase 2 — Offline library
- Explicit save/import of local resources.
- Metadata, content digest, source/reference, and saved timestamp.
- Browse saved items without a network connection.
- Clear stale, missing, and integrity-failure states.

### Phase 3 — Resolver adapter
- Define a versioned request/response contract.
- Send only supported structured references and bounded budgets.
- Preserve OK / DEFER / REFUSE distinctly.
- Verify returned bytes before presentation.
- Never interpret a resolved pointer as identity, permission, or executable code.

### Phase 4 — Controlled network browsing
- Add a transport layer only after selecting the target runtime and security model.
- Explicit user controls for online access.
- Origin isolation, safe content handling, download controls, and storage limits.
- Do not proxy arbitrary destinations through Oscar-resolve.

### Phase 5 — Field validation
- Test offline behavior with airplane mode / disconnected network.
- Test malformed references, missing objects, expired resources, and digest mismatches.
- Test that a denied or deferred resolution cannot silently fall back to an unsafe action.
- Publish measured results, not aspirational status.

## Non-goals for the first milestone
- Replacing Chrome, Firefox, or WebKit.
- Building a general-purpose DNS resolver.
- Crawling or scanning networks.
- Treating a URL or content hash as proof of identity or authorization.
- Bundling Phonecian Oscar's model client into the browser.
- Sharing private machine addresses, credentials, or tokens in this public repository.

## Open implementation decision

The repository has not yet selected a native application runtime or an embedded browser engine. That decision should be made before implementing a production page renderer. The architecture intentionally does not pretend that a static HTML mockup is a browser engine.

## Shared protocol architecture — Venetian Common Frame

Canoe's shared protocol contract is documented in [docs/VENETIAN_COMMON_FRAME_SPEC_V0.1.md](docs/VENETIAN_COMMON_FRAME_SPEC_V0.1.md). It is an architecture proposal, not a claim of implemented interoperability.

The core exchange is point-first: ANNOUNCE (locator may be empty) → INQUIRE → LOCATE → TRANSFER. Forward and reverse are explicit point-traversal semantics. A pointer is not content, identity, authorization, or a transport.

The spec is maintained in this repository only. Chirp Bridge, Phonecian Oscar, Venice Bridge, and other projects remain separate; this document does not modify them or enroll them automatically. The current Chirp 13-byte header is treated as an observed legacy frame, not silently redefined as the final VCF wire format. Sequence, expiry, empty-locator encoding, and registry IDs require a later tested wire profile.

## Browser base decision

For the first Linux field prototype, use **Luakit as an installed upstream browser shell**, not as a copied or vendored codebase. It is a small WebKitGTK browser framework extensible in Lua and is packaged for Debian/Ubuntu. On a compatible graphical Linux machine with package repositories configured, the fastest smoke test is:

```sh
sudo apt update
sudo apt install luakit
luakit
```

This is a quick way to get an existing browser running; it is not a five-minute guarantee on every machine, and it does not create a Canoe build or Android app. Keep the upstream browser separate while we prototype Canoe's offline point catalogue and VCF adapter. Before distributing modified Luakit code, review and comply with its upstream license and WebKitGTK security/update requirements.
