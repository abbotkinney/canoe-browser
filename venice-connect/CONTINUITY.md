# Optional offline continuity

Store-carry-forward is an optional local capability, not a prerequisite for discovery or portal operation.

## Queue contract

Each queued item has an opaque item ID, content digest, destination capability, creation time, expiry, byte length, retry budget, and explicit user/application authorization. Payloads are bounded and stored locally by the owning application.

## Delivery rules

- Queue only payloads the user or application explicitly authorized.
- Enforce per-item and total byte quotas, expiry, deduplication by stable item ID/digest, and bounded retries.
- Do not store credentials or consent secrets in queued payload metadata.
- Forward only over an adapter that declares the required destination capability and policy.
- Return delivered, deferred, expired, refused, or failed distinctly.
- Never claim that store-carry-forward creates internet connectivity in a dead zone; it moves eligible data when a path becomes available.

The queue may be disabled entirely. Venice Connect's stateless discovery and portal contracts continue to work.
