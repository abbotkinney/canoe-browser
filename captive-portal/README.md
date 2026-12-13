# Canoe Captive Portal

This is the Canoe-owned captive portal experience for a Venice Network gateway.

## Gateway engine

Use **openNDS** as the captive gateway engine. Canoe supplies the portal experience; openNDS detects captive clients, controls the gateway firewall/session, and performs authorization.

## Files

- `index.html`, `style.css`, `app.js`: standalone visual preview. The preview deliberately does not authorize network access.
- `opennds/theme_canoe.sh`: native openNDS ThemeSpec adapter. It renders Canoe from the gateway and submits the openNDS session token through the supported pre-auth flow. The gateway's `auth_log()` performs authorization.
- `opennds/README.md`: installation requirements, configuration, and deployment verification.

## Important status

The ThemeSpec adapter has now been added to the repository, but **it is not deployed or verified on a live gateway**. No router in the current work session has been configured. A static preview or hosted page cannot grant internet access.

The adapter requires a router/gateway under Venice Network control that runs openNDS and actually routes the client Wi-Fi/LAN traffic to a working WAN uplink. A grocery store's captive portal, a phone, a modem-only device, or a stock ISP gateway without openNDS cannot run it.

## Intended flow

1. Client joins the Venice SSID and receives DHCP/DNS from the Venice gateway.
2. openNDS detects the unauthenticated client and invokes the Canoe ThemeSpec.
3. The client accepts the terms and submits the openNDS session token.
4. openNDS validates the request and calls the ThemeSpec landing function.
5. `auth_log()` asks openNDS to authorize the client under the gateway's firewall and session policy.
6. The page reports success only when openNDS returns `ndsstatus=authenticated`.

The browser page is never the authority. The gateway is.

## Privacy and safety

- No name, email address, or phone number is required for basic click-through access.
- Do not place gateway control sockets, shared secrets, or RP13E peer keys in browser code.
- Keep internet access and local-service access as separate gateway policy decisions.
- Do not deploy until the adapter has been syntax-checked on the target and verified against the installed openNDS release.

## References

- [openNDS documentation](https://opennds.readthedocs.io/en/latest/)
- [ThemeSpec lifecycle](https://opennds.readthedocs.io/en/stable/themespec.html)
- [openNDS configuration](https://opennds.readthedocs.io/en/stable/config.html)
