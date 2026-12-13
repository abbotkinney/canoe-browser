# Implementation status

This increment makes the Android phone the first-class target for Venice Connect.

| Area | Implemented | Boundary |
|---|---|---|
| Android phone handoff | Android-browser detection and explicit intent request for Android's Internet / Wi-Fi panel | Android may reject browser intent handoff; manual Settings path remains available |
| Installable portal | PWA manifest, home-screen install affordance, service worker, offline shell cache | First visit needs internet; dynamic network data is not fabricated or cached as live |
| Android native host | Existing capability bridge detection retained | Repository still has no Android Gradle app module; native bridge can be wired when that source is available |
| AT&T / Passpoint | Phone-facing explanation and authorized provider enrollment handoff | AT&T must provision an eligible profile; Android manages installed profiles |
| OpenRoaming | User-authorized HTTPS IdP/operator handoff | Operator AAA, RadSec, federation trust and credentials remain external |
| Network Atlas | Stateless feed import, provenance and expiry-aware display | Real operator feeds and signed publisher trust still required |

The portal requests Android system settings only after a user taps the button. It does not silently change Wi-Fi, scan, read saved credentials, or install operator profiles.
