# Adapter contract v0.1

An adapter is a replaceable boundary around an OS API, operator service, or transport. The coordinator does not import provider-specific SDKs.

## Required metadata

Each adapter declares:
- stable `id` and semantic `version`;
- supported capability names;
- platform/runtime requirements;
- whether operations are read-only or side-effecting;
- policy/consent requirements;
- data-retention and credential-handling behavior.

## Operations

Conceptual interface:

- `capabilities(context) -> CapabilitySet`
- `discover(context) -> Observation[]`
- `prepare(context, networkRef) -> PrepareResult`
- `connect(context, networkRef, authorization) -> ConnectionResult`
- `status(context, connectionRef) -> StatusResult`
- `disconnect(context, connectionRef) -> DisconnectResult`

Every call receives a complete context: request ID, deadline, current time, platform, user authorization reference, and policy version. No adapter may rely on undocumented global state. Adapter-internal protocol state may exist where required by the underlying standard, but it remains owned by that adapter/provider and is exposed through opaque references.

## Result envelope

All results include `request_id`, `adapter_id`, `adapter_version`, `observed_at`, `outcome`, and `evidence`. Outcomes are `ok`, `defer`, `refuse`, `unavailable`, or `error`. Preserve these distinctions end-to-end.

## Idempotency and retries

Read operations should be safe to repeat. Side-effecting operations carry an idempotency key and explicit deadline. A timeout after a side effect is an unknown outcome, not proof of failure; query status before retrying. Never silently replay a consent, payment, or credential-enrollment action.

## Reference JavaScript core

`core/stateless.js` implements validation and deterministic observation projection only. It deliberately does not perform radio operations, HTTP calls, credential storage, or federation authentication.
