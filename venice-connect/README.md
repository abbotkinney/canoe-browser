# Venice Connect

Venice Connect is Canoe's portal-first, stateless-first connectivity coordination layer. It is an adapter host and policy boundary, not a Wi-Fi driver, identity provider, RADIUS server, or network operator.

## Design commitments

- **Stateless core:** every decision is a pure projection of explicit inputs; no required service database, server session, global mutable registry, or hidden process cache.
- **External authority:** the OS owns radio association and credential storage; operators own authentication, accounting, consent terms, and revocation; identity providers own identities.
- **Portable evidence:** discovery is represented as timestamped observations with provenance and expiry. A discovered network is not necessarily reachable or usable.
- **Replaceable dependencies:** Passpoint, OpenRoaming, legacy portal, mesh, cellular, wired, and LWeb/RP13 transports sit behind adapter contracts.
- **No silent access:** the user must authorize onboarding and any terms acceptance; no portal, payment, access control, or anti-abuse bypass.
- **Offline-first:** portal and local resource catalogue can work without internet. Deferred delivery is an optional bounded local capability, not a server requirement.

## Structure

- [Architecture](ARCHITECTURE.md)
- [Adapter contract](ADAPTER_CONTRACT.md)
- [Observation and feed format](DISCOVERY.md)
- [Identity and credentials](IDENTITY.md)
- [Consent and policy](POLICY.md)
- [Offline continuity](CONTINUITY.md)
- [Integration roadmap](ROADMAP.md)
- [Reference core](core/stateless.js)
- [Reference tests](tests/stateless.test.mjs)

## Current implementation boundary

This commit adds the subsystem specification and a dependency-free JavaScript reference core. It does not claim Android system-level Wi-Fi control, an installed Passpoint profile, a running RADIUS/IdP federation, a live discovery service, or a production portal UI. Those require OS/operator integrations and explicit deployment authority.

## External references (adapters, not vendored dependencies)

- OpenWrt Passpoint: https://github.com/hgot07/openwrt-passpoint
- WBA OpenRoaming connector: https://github.com/wireless-broadband-alliance/wba-openroaming-connector
- Wi-Fi Provisioning Toolkit: https://github.com/hgot07/WiFiProvisioningToolkit
- WBA OpenRoaming portal: https://github.com/wireless-broadband-alliance/wba-openroaming-portal

No external repository is copied into Canoe. Each integration must pass its own license, security, platform, and operator review.
