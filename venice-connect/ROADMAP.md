# Implementation roadmap

## Delivered in this foundation

- Stateless-first architecture and authority boundaries.
- Versioned observation contract and deterministic state projection.
- Adapter metadata/operation contract.
- Credential-reference and consent rules.
- Optional continuity queue contract.
- Dependency-free reference tests.

## Next implementation slices

1. **Canoe portal surface:** network directory, evidence/freshness labels, operator portal handoff, consent summary, connection status.
2. **Android adapter:** capability detection and user-mediated system intents/profile provisioning; no promise of silent association or background scanning.
3. **Passpoint adapter:** consume OS-supported Passpoint profiles; test against participating OpenWrt APs.
4. **OpenRoaming integration:** operator-side FreeRADIUS/RadSecProxy/IdP connector deployed by a participating operator; Canoe remains a client.
5. **Discovery feeds:** signed static feed format and multi-source merge with provenance.
6. **Mesh/LWeb adapter:** bridge local-only resources and RP13/RP13E/R-LINK through separate documented contracts; do not alter their wire formats here.
7. **Continuity queue:** local bounded queue only after portal/transport boundaries are stable.

## Dependency selection

- OpenWrt Passpoint: reference/configuration for participating OpenWrt access points and station support.
- WBA OpenRoaming connector: operator-side federation reference, not bundled into Canoe.
- Wi-Fi Provisioning Toolkit: profile provisioning reference; verify platform support and current license before adoption.
- WBA portal: UX/operator management reference only; its server stack is not a Canoe dependency.
- WiGLE-derived trackers: optional seed data only, never live reachability proof.

No external dependency is vendored in this foundation. Pin versions and perform license/security review before adding any library or binary.
