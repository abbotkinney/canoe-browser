# Venice Connect

Venice Connect is Canoe's portal-first, stateless-first connectivity coordination layer. It is an adapter host and policy boundary, not a Wi-Fi driver, identity provider, RADIUS server, or network operator.

## Five implementation tracks

1. **Portal:** [open the portal source](portal/index.html). Responsive static UI with local feed import and authorized handoffs.
2. **Android:** [native host bridge contract](ANDROID_HOST_CONTRACT.md), plus browser-side capability and Wi-Fi settings adapter.
3. **Passpoint:** user-initiated provider enrollment handoff and native provisioning boundary.
4. **OpenRoaming:** client provisioning handoff and [operator deployment requirements](OPENROAMING_OPERATOR_INTEGRATION.md).
5. **Network Atlas:** stateless feed parser, provenance-preserving merge, expiry-aware display, and a clearly synthetic [demo feed](atlas/demo-feed.json).\n6. **LWeb machine network:** read-only WebSocket adapter to the same versioned topology snapshots consumed by the LWeb map; it does not create a parallel topology database or transmit RP13 frames.

## Design commitments

- No mandatory central server, account, database, or session store.
- Each adapter receives explicit request context and returns bounded outcomes.
- Operators and identity providers retain authentication, accounting, consent, and revocation authority.
- Credentials remain in OS/provider stores; Canoe carries opaque references only.
- Discovery observations expire and are never promoted to authenticated or internet-verified without current evidence.
- No silent access, portal bypass, credential scraping, or background scanning.
- Atlas feed imports are held in page memory and cleared when the page is closed/refreshed.\n- LWeb topology is a separate RF/DTN network domain; its online status does not depend on conventional Internet connectivity. Canoe displays only host-admitted snapshots and never upgrades discovery into membership or authorization.

## Android phone use

- [Android phone integration guide](ANDROID_PHONE.md)
- [Android host contract](ANDROID_HOST_CONTRACT.md)

## Key documents

- [Architecture](ARCHITECTURE.md)
- [Adapter contract](ADAPTER_CONTRACT.md)
- [Discovery format](DISCOVERY.md)
- [Identity and credentials](IDENTITY.md)
- [Consent and policy](POLICY.md)
- [Offline continuity](CONTINUITY.md)
- [Implementation status and remaining dependencies](IMPLEMENTATION_STATUS.md)
- [Roadmap](ROADMAP.md)

## Implementation boundary

The portal and browser-side adapters are implemented as a static prototype. The LWeb Machine Network panel connects to the RP13 host read-only snapshot endpoint (default host port 8766); it consumes the same schema as the LWeb map. The host endpoint must be explicitly configured and reachable. The portal does not scan RF, operate the radio, or grant network authority. This repository has no native Android Gradle project, so the native bridge implementation remains an integration task for Canoe's Android host. Passpoint profile installation requires that host and a participating provider. OpenRoaming authentication requires an operator/IdP federation deployment. Atlas publisher signatures and production feeds are not yet configured.

No external repository is copied into Canoe. External projects are integration references and optional operator-side dependencies, not runtime requirements of the stateless core.
