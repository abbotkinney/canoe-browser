# Venice.local Community Catalogue v1

Status: **proposed v1 contract; client discovery integration implemented, hosted catalogue not yet deployed.**

## Purpose

A Venice.local catalogue is a small, ordinary HTTP(S) JSON document hosted by a device or local server on the same LAN. Canoe discovers the host through mDNS/DNS-SD, then opens the advertised catalogue path. The catalogue is an index, not a transport: page downloads, audio streaming, calling, and VCF transfers continue to use their own protocols.

No central cloud account or internet connection is required. Multiple hosts may publish independent catalogues; Canoe must not assume there is one authoritative server.

## Discovery advertisement

Advertise the host as an ordinary DNS-SD HTTP or HTTPS service:

- Service type: `_http._tcp.` or `_https._tcp.`
- TXT `venice=1` marks the service as Venice.local catalogue-aware.
- TXT `catalog=/venice/catalog/v1/index.json` is the absolute-path catalogue endpoint.
- Optional TXT `name=<short human-readable host name>`.
- Optional TXT `version=1`.

Canoe bounds TXT metadata and treats every TXT value as untrusted. It only accepts a catalogue path beginning with one slash, not two, and rejects backslashes and dot-dot traversal. The browser opens the path on the discovered host and port; it does not fetch arbitrary TXT URLs.

## Catalogue JSON

Content type: `application/json; charset=utf-8`

Top-level fields:

- `schema`: exactly `venice.catalog.v1`
- `title`: catalogue display name, 1–120 characters
- `updated`: ISO-8601 UTC timestamp
- `items`: array, maximum 200 entries

Each item:

- `id`: stable publisher-local identifier, 1–80 characters
- `type`: one of `website`, `music`, `event`, `service`, `document`
- `title`: 1–120 characters
- `description`: optional, max 300 characters
- `url`: relative path beginning with one slash, or absolute HTTP(S) URL on the same host. Do not embed executable schemes such as javascript:, data:, file:, or canoe:.
- `updated`: optional ISO-8601 UTC timestamp

Publishers should keep catalogues small, use stable IDs, and remove stale entries. Clients should cap response size at 256 KiB, cap item count at 200, ignore unknown fields, and reject malformed or unsupported schema versions.

## Example

See [../examples/venice-catalog/index.json](../examples/venice-catalog/index.json).

## Trust and safety

Discovery is not authentication. A nearby device can advertise a misleading name or catalogue. Canoe must show the publisher/host identity as an unverified local network source and must not auto-run content, auto-download files, or silently grant permissions. Opening a catalogue is a user action. HTTP catalogues are plaintext and should be used only on networks the user trusts; HTTPS requires a certificate trusted by the device. No encryption is added to VCF V1.

## Implementation boundaries

- L1 discovers explicitly advertised HTTP(S) services.
- L2 provides an on-device fallback home screen.
- L3 defines this catalogue format and opens an advertised catalogue endpoint from Canoe's discovered-service list.
- L3 native reader fetches bounded JSON and renders validated entries as native cards.
- L4 optionally combines multiple independently discovered publishers into one native directory; no central catalogue is required.
- A hosted community catalogue, catalogue parser/rendered card view, publisher tool, and music streaming index remain future work.
- Ordinary web requests do not travel through VCF UDP.
