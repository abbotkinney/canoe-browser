# Venice Connect implementation status

This increment adds the first user-facing portal and the first client-side integration surfaces.

| Workstream | Included now | Still requires |
|---|---|---|
| Canoe portal | Responsive static portal, feed import, visible connection handoffs | Embedding in Canoe's eventual native browser shell |
| Android adapter | Browser-side bridge contract, capability detection, Wi-Fi settings handoff | Native Android host implementation; repository has no Android project |
| Passpoint | Adapter and provider HTTPS enrollment handoff | Android Passpoint API host + participating provider profile |
| OpenRoaming | Client provisioning handoff + operator deployment boundary | Operator AAA, RadSec/IdP, federation trust and credentials |
| Network Atlas | Stateless feed parser, merge, expiry-aware display, synthetic fixture | Signed publisher verification and real operator feeds |

The portal is a usable static prototype. It does not scan the environment, join networks, install profiles, authenticate against OpenRoaming, or claim real coverage. No user testing is required for this development milestone; checks are automated in CI.
