# Implementation roadmap

## Implemented in this branch

- Portal-first responsive Canoe connectivity page.
- Local Atlas feed import, bounded JSON parsing, provenance-preserving merge, expiry-aware projection.
- Synthetic fixture clearly labelled as demo data, never real coverage.
- Android browser-side bridge adapter and native host contract.
- Passpoint provider enrollment handoff with HTTPS-only URL validation.
- OpenRoaming provisioning handoff and operator-side deployment requirements.
- Dependency-free tests and CI syntax/regression checks.
- No external dependencies vendored and no mandatory central service.

## Remaining platform / operator work

1. Add the native Android bridge inside Canoe's Android host when that host project exists.
2. Connect Passpoint enrollment to an authorized provider profile and supported Android APIs.
3. A participating operator must deploy and configure OpenRoaming AAA, RadSec, IdP trust, certificates, policy, and accounting.
4. Add publisher signatures and trust roots before treating Atlas feeds as authenticated.
5. Add real operator-published feeds; do not substitute synthetic or crowd-sourced listings for current reachability evidence.
6. Later, add RP13/RP13E/R-LINK and LWeb adapters under their existing wire and governance boundaries.

## Dependency selection

- OpenWrt Passpoint: participating AP and station configuration reference.
- WBA OpenRoaming connector: operator-side federation reference.
- Wi-Fi Provisioning Toolkit: profile provisioning reference; evaluate platform support and license before adoption.
- WBA portal: operator UX/API reference, not a Canoe runtime dependency.
- WiGLE-derived trackers: optional discovery seed data only, never live reachability proof.

No production identity provider, operator secret, RADIUS certificate, or user credential is included in this repository.
