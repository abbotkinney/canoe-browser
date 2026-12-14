# OpenRoaming integration boundary

OpenRoaming is not a client-side login API that Canoe can create by itself. A working federation requires participating network operators, an identity provider, trusted federation configuration, certificates, and operational AAA infrastructure.

## Canoe responsibilities

- Show the selected operator / identity-provider provisioning portal.
- Use HTTPS-only, user-initiated handoff.
- Accept only explicit provider/OS confirmation for enrollment status.
- Keep credential material in the OS or identity-provider flow.
- Report the difference between portal opened, profile provisioned, authenticated, and internet verified.

## Operator responsibilities

- Configure Passpoint / Hotspot 2.0 advertisements and applicable roaming consortium identifiers.
- Operate or contract the authentication infrastructure (for example FreeRADIUS and RadSec proxy).
- Establish federation trust, certificates, routing, policy, accounting, and incident handling.
- Publish its own onboarding and support portal.
- Provide revocation and status mechanisms.

## Reference projects

- WBA OpenRoaming connector: https://github.com/wireless-broadband-alliance/wba-openroaming-connector
- WBA OpenRoaming portal: https://github.com/wireless-broadband-alliance/wba-openroaming-portal
- OpenWrt Passpoint reference: https://github.com/hgot07/openwrt-passpoint

These are references for operator deployments and provisioning flows, not dependencies that run inside the Canoe browser. Do not commit certificates, RADIUS shared secrets, private keys, or user credentials to this repository.
