# Canoe on an openNDS gateway

This directory contains the first gateway-side integration, not a browser-only mock:

- `theme_canoe.sh`: openNDS ThemeSpec splash sequence.
- It submits the openNDS session token back to `/opennds_preauth/`.
- It delegates the actual authorization to openNDS's `auth_log()` library function.
- It does not call `ndsctl`, change firewall rules, or trust a browser-side success flag.

## Requirements

This must be installed on a router/gateway that:

1. Runs OpenWrt or a supported Linux router distribution.
2. Has a working WAN uplink and LAN/Wi-Fi interface routed through the gateway.
3. Has openNDS installed and already working in its default click-to-continue mode.
4. Uses a compatible openNDS release with ThemeSpec support (openNDS 9+; validate against the installed release).

A normal grocery-store Wi-Fi network, phone, browser, modem-only device, or ISP gateway that does not run openNDS cannot run this adapter. Canoe cannot grant access on a third-party network.

## Install

Copy `theme_canoe.sh` to the gateway at:

`/usr/lib/opennds/theme_canoe.sh`

Make it executable:

`chmod 755 /usr/lib/opennds/theme_canoe.sh`

Back up the current openNDS configuration, then set the ThemeSpec mode:

```sh
uci set opennds.@opennds[0].login_option_enabled='3'
uci set opennds.@opennds[0].themespec_path='/usr/lib/opennds/theme_canoe.sh'
uci commit opennds
service opennds restart
```

If the router's config uses a named UCI section rather than `@opennds[0]`, apply the same two options to that existing openNDS section. Do not create a second openNDS instance.

## Network and firewall requirements

openNDS must be the gateway actually routing client traffic. The client Wi-Fi/LAN interface must be configured as an openNDS gateway interface, and the gateway must have a working upstream route, DNS, DHCP, and NAT/firewall policy. Merely hosting the HTML file on a web server does not create a captive portal.

Do not bridge around the gateway or expose the router's control socket to clients. Keep the openNDS control interface local to the gateway.

## Expected flow

1. A client joins the Venice SSID and receives DHCP/DNS configuration from this gateway.
2. openNDS detects the unauthenticated client and serves this ThemeSpec.
3. The user accepts the terms and submits the openNDS session token.
4. The gateway's own `libopennds.sh` validates the request and calls the ThemeSpec landing function.
5. `auth_log()` asks openNDS to authorize the client under the gateway's configured session limits and firewall rules.
6. The landing page reports success only when openNDS returns `ndsstatus=authenticated`.

The gateway is the authority. The page cannot authorize a client by itself.

## Verification before deployment

- Confirm the gateway's default openNDS click-through works before installing this ThemeSpec.
- Run a shell syntax check with the target's shell (for example `sh -n theme_canoe.sh`).
- Confirm the configured ThemeSpec path exists and is executable.
- Inspect openNDS logs after a complete authorization attempt.
- Verify an unauthenticated client is blocked and an authenticated client receives only the routes and services permitted by the gateway policy.
- Verify session timeout, reboot behavior, and WAN-down behavior.

This repository change does not install openNDS on hardware, configure an SSID/WAN, or prove live internet access. Those steps require a gateway under Venice Network control. The adapter must be validated on the actual installed openNDS version before being used in production.

## Upstream documentation

- [openNDS overview](https://opennds.readthedocs.io/en/latest/)
- [ThemeSpec lifecycle and auth_log](https://opennds.readthedocs.io/en/stable/themespec.html)
- [Configuration options](https://opennds.readthedocs.io/en/stable/config.html)
- [Upstream project](https://github.com/openNDS/openNDS)

The ThemeSpec interface and lifecycle are defined by openNDS. This adapter is an independent Canoe implementation and does not replace or modify openNDS's `libopennds.sh`.
