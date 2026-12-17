# Implementation status

This increment makes the Android phone the first-class target for Venice Connect.

| Area | Implemented | Boundary |
|---|---|---|
| Android phone handoff | Android-browser detection and explicit intent request for Android's Internet / Wi-Fi panel | Android may reject browser intent handoff; manual Settings path remains available |
| Installable portal | PWA manifest, home-screen install affordance, service worker, offline shell cache | First visit needs internet; dynamic network data is not fabricated or cached as live |
| Android native host | Existing capability bridge detection retained | Repository still has no Android Gradle app module; native bridge can be wired when that source is available |
| AT&T / Passpoint | Phone-facing explanation and authorized provider enrollment handoff | AT&T must provision an eligible profile; Android manages installed profiles |
| OpenRoaming | User-authorized HTTPS IdP/operator handoff | Operator AAA, RadSec, federation trust and credentials remain external |
| Network Atlas | Stateless feed import, provenance and expiry-aware display | Real operator feeds and signed publisher trust still required |\n| LWeb machine network | Read-only WebSocket client, snapshot validation, node/relationship display, standalone bundle and service-worker integration | Requires the RP13 host endpoint on a trusted LAN/VPN or TLS proxy; no RF discovery, radio control, authorization, or live hardware test is claimed |

The portal requests Android system settings only after a user taps the button. It does not silently change Wi-Fi, scan, read saved credentials, or install operator profiles.
\n\nThe LWeb panel consumes schema-version-1 snapshots from the RP13 host topology endpoint. Canoe and the LWeb map are read-only projections of the same host state. The topology WebSocket prototype has no TLS or client authentication; it must not be exposed publicly. Use wss:// through a trusted TLS proxy when the portal is served over HTTPS.\n