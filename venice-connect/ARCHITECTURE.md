# Venice Connect architecture

## Position in Canoe

Canoe owns the person-facing portal and navigation experience. Venice Connect coordinates discovery evidence, user-authorized onboarding, adapter selection, connection status, and optional deferred delivery. It does not replace the browser engine or own the underlying network.

```text
Canoe portal / navigation
        |
        v
Venice Connect stateless coordinator
  |       |         |          |
  |       |         |          +-- policy evaluator (explicit consent + authority)
  |       |         +------------- identity references (never secret material)
  |       +----------------------- observations (provenance + expiry)
  +------------------------------- adapter contracts
        |
        +-- OS network APIs / Passpoint profiles
        +-- operator portal / OpenRoaming federation
        +-- Wi-Fi / cellular / wired / mesh / LWeb transports
        +-- optional local continuity queue
```

## Stateless core, stateful edges

The core receives complete request context and returns a deterministic result. It does not remember prior requests. A caller can repeat the same input and receive the same decision, provided the policy version and clock input are the same.

Some state is unavoidable, but belongs to the authority that owns it:

| State | Owner | Canoe representation |
|---|---|---|
| Wi-Fi association and radio state | Operating system | transient status observation |
| Passpoint subscription/profile | OS and authorized provider | opaque profile reference + provider metadata |
| Authentication/accounting | operator AAA / IdP | external transaction reference/status |
| Consent and legal acceptance | user + operator | signed/receipted consent assertion where supported |
| Revocation and trust policy | issuer/operator/federation | versioned policy/trust evidence |
| Discovery freshness | feed publisher; optionally local cache | timestamped expiring observation |
| Deferred payloads | user's device | optional bounded local queue |

No single Venice Connect server is required. A future federation directory can be replicated or queried from multiple sources; it must not become a hidden authority for access.

## Request/response model

Every operation is an explicit input/output exchange:
1. caller supplies operation, adapter ID, request ID, policy version, current time, and bounded arguments;
2. adapter performs only the platform/provider operation it is authorized to perform;
3. adapter returns a typed result and evidence/provenance;
4. stateless core validates shape, expiry, capability, and policy;
5. Canoe renders the result and asks for any required user decision.

No session affinity is required. A request can be retried with the same idempotency key. Side-effecting operations must be idempotent at the provider boundary or return an explicit unknown outcome; the coordinator must not pretend they are exactly-once.

## Network states are evidence states

`discovered`, `advertised`, `reachable`, `authenticated`, `internet_verified`, `local_only`, `unavailable`, and `expired` are distinct. A feed can assert advertised, but only a current platform/provider observation can establish reachability or authentication. Internet verification is a time-bounded probe result, not a permanent property.

## Trust and security boundaries

- Never accept a network advertisement as proof of identity or permission.
- Validate issuer, signature, expiry, audience, and policy where signed records are available.
- Bind consent to operator, purpose, terms version, and time; do not infer blanket consent.
- Do not collect unrelated network passwords or extract secrets from OS profiles.
- Keep untrusted discovery feeds as data. Never execute feed-provided code or URLs as commands.
- Enforce bounds on response size, scan scope, retries, queue bytes, and expiry.
- Use platform-supported APIs; Android controls association, profile installation, permissions, and background behavior.
- Avoid storing credentials in browser storage, logs, URLs, or telemetry.

## Dependency posture

External projects are integration targets and design references, not runtime dependencies of the core. Each adapter is optional and capability-declared. If a dependency disappears, its adapter can be disabled without disabling the portal or other transports.
