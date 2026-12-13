# Canoe Captive Portal

This is the Canoe-owned captive portal experience. It is designed as the front door for the Venice local network: local services first, internet access only when the gateway makes it available.

## Engine decision

Use **openNDS** as the captive gateway engine, with Canoe providing the portal experience. Do not build a second firewall/captive engine in the browser. Do not use legacy NoDogSplash as the primary integration target.

Why openNDS:
- Supports traditional captive portal detection (CPD).
- Supports Captive Portal Identification (CPI), including DHCP option 114 (RFC 8910) and the RFC 8908 API.
- Supports custom ThemeSpec splash-page sequences and a Forward Authentication Service (FAS) API.
- Can run the portal locally on the router or on a separate LAN service.

NoDogSplash is the older, deliberately minimal sibling focused on a single static templated splash page. openNDS is the better fit for Canoe's custom portal and future service integration.

## Current contents

- index.html: responsive Canoe portal front door.
- style.css: lightweight mobile-first styling, no framework.
- app.js: fail-closed preview behavior. It never pretends to authorize a client.
- The portal is a UI preview; it is not yet wired to a running openNDS gateway.

## Intended network flow

1. A phone joins the Venice Wi-Fi network and receives an address from the gateway.
2. openNDS detects captive state through CPD and/or advertises the portal URL using DHCP option 114 where supported.
3. openNDS serves or redirects to the Canoe portal.
4. The Canoe portal displays the network, local services, and the gateway's actual connection state.
5. A user action is submitted to the openNDS ThemeSpec/FAS adapter. The gateway validates the request and grants the appropriate network session.
6. Canoe opens as the local network home. Internet access remains a separate gateway policy.

## Security and privacy rules

- Do not collect names, email addresses, phone numbers, or device fingerprints by default.
- A connected Wi-Fi client is not automatically a trusted identity.
- The portal UI does not grant access; only the gateway can authorize a session.
- Do not expose openNDS control interfaces to untrusted clients.
- Do not put shared secrets or RP13E peer keys in browser JavaScript, query strings, or static files.
- Keep the portal available locally even when the internet uplink is down.
- Use openNDS FAS secure mode and its documented authentication flow when a separate FAS service is deployed. The FAS key remains a gateway/FAS secret.

## Integration status

The current page is a static preview. The next implementation step is a small openNDS ThemeSpec adapter that renders this Canoe experience through openNDS's native pre-authentication library, followed by the gateway session/status bridge. The adapter must use the exact installed openNDS version's API; it must not copy or modify openNDS's internal library.

Do not enable a real access button or publish the portal as an operational hotspot until the gateway adapter and firewall policy are installed and checked.

## References

- openNDS project: https://github.com/openNDS/openNDS
- openNDS documentation: https://opennds.readthedocs.io/en/latest/
- ThemeSpec: https://opennds.readthedocs.io/en/latest/themespec.html
- FAS: https://opennds.readthedocs.io/en/latest/fas.html
