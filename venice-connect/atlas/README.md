# Network Atlas

The Atlas is a federated directory of expiring observations, not a central truth database.

## Feed schema

`venice-connect.atlas/1` JSON document:

- `publisher`: human-readable publisher label
- `published_at`: RFC 3339 timestamp
- `observations`: bounded list of `venice-connect.observation/1` records

Each record must include its source, claim, observed/expiry timestamps, network identifier, and transport. Preserve publisher/source provenance. The portal imports a feed from a local file; no account or central database is required. An optional HTTPS feed endpoint can be added later behind the same parser.

## Trust model

A syntactically valid feed is not necessarily authentic. Before production federation, publisher signatures and trust roots must be added as a separate verification layer. Until then, the UI treats imported records as unverified claims and never promotes them to live reachability or authenticated status.

## Privacy and resource limits

- Import is limited to 1 MiB and 5,000 observations.
- Feed data is held in page memory only and is cleared on refresh/close.
- No client location, stable device identifier, or scan results are uploaded.
- The demo feed contains synthetic entries and must never be represented as real coverage.
