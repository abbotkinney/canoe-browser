# Consent and policy

Connectivity is opt-in and operator-authorized.

Before a side effect, policy must establish:
1. the user explicitly requested the operation;
2. the target operator/network identity is sufficiently verified;
3. the adapter declares the required capability;
4. operator terms/consent are presented when required;
5. the user accepted the exact terms version and purpose;
6. credential/profile use is authorized for this operator and audience;
7. the operation is within the request deadline and resource budget.

Consent is scoped, not global. Changing operator, terms version, purpose, credential, or material policy invalidates the prior consent. Preserve operator-owned accounting and revocation.

Legacy captive portals remain supported as a visible onboarding bridge: show the operator's actual portal, allow the user to complete its lawful process, and report completion accurately. Do not bypass login, payment, terms, anti-abuse controls, or access restrictions.

A stateless coordinator can validate a signed consent assertion supplied with each request. If a provider cannot issue portable consent evidence, the provider retains its own transaction state and returns an opaque transaction reference.
