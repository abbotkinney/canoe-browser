# Identity and credential references

Venice Connect must not become a password vault.

## Rules

- Credentials remain in the OS credential store, Passpoint profile store, or the authorized identity provider.
- Canoe stores only an opaque reference, issuer/provider identifier, allowed audience/scope, expiry, and revocation/status reference.
- Never place passwords, private keys, EAP secrets, bearer tokens, or full credential profiles in browser local storage, logs, analytics, URLs, discovery feeds, or Git.
- Never scrape credentials from unrelated Wi-Fi networks.
- User enrollment and profile installation must use platform-supported, user-visible flows.
- A missing or expired credential yields `DEFER` or `REFUSE`; do not silently downgrade to an insecure or unrelated network.

## Passpoint / OpenRoaming

Passpoint is an OS/network capability, not a generic browser API. The adapter detects platform support and invokes supported profile/onboarding mechanisms. OpenRoaming authentication and accounting remain with participating operators, federation infrastructure, and identity providers. Canoe can present the portal and explain the result; it cannot manufacture federation membership.
