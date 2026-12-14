# Discovery and observation format

Discovery is a collection of claims and measurements, not a list of guaranteed usable networks.

## Observation fields

A portable observation contains:
- `schema`: `venice-connect.observation/1`
- `network_id`: stable operator/network identifier where known (not just SSID)
- `source`: publisher/adapter identifier
- `observed_at`, `expires_at`: RFC 3339 timestamps
- `claim`: one of advertised, reachable, authenticated, internet_verified, local_only, unavailable
- `confidence`: optional bounded value from 0 to 1
- `evidence_ref`: optional opaque reference to supporting evidence
- `transport`: e.g. wifi, passpoint, openroaming, mesh, wired, cellular, lweb
- `attributes`: non-secret descriptive metadata only

SSID/BSSID are discovery hints, not operator identity. Avoid publishing precise client location or stable device identifiers.

## Freshness rules

- Reject malformed timestamps and observations whose expiry precedes observation time.
- Treat expired claims as expired, regardless of cached display state.
- Do not promote advertised to reachable, reachable to authenticated, or authenticated to internet_verified without fresh evidence for that exact transition.
- Keep contradictory claims from different sources side-by-side with provenance; do not silently merge them into certainty.
- Feed ingestion is bounded, rate-limited, and read-only.

## Feed exchange

Feeds may be static files, signed bundles, or HTTP responses. The stateless core accepts already-decoded observation objects. Transport, signature verification, and publisher trust are adapter responsibilities. A feed must not contain executable code or instructions.
