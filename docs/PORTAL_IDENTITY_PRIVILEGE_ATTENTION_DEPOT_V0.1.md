# Canoe Portal — Identity, Privilege, Attention, and Depot Model (Draft 0.1)

## Purpose

Canoe is a persistent local network environment whose captive portal is its front door. It is not defined as a replacement for Chrome, Firefox, or a general-purpose browser engine. A participant arrives through a supported network transport and continues to use the same local Canoe environment to discover services, resources, devices, and permitted actions.

This document defines the participant and authority model. It is additive to the existing VCF/13-byte wire profile. It does not change opcodes, frame sizes, byte order, or wire encoding.

## Four separate questions

Never collapse these into one trust level:

1. **Identity — what participant or service is this?** A device or service may be observed without being identified. A network address, MAC address, hostname, user-agent, protocol advertisement, or object digest is not proof of identity.
2. **Capability — what can it technically do?** Examples: display, storage, sensors, compute, supported protocols, object formats, and transports. Capability is descriptive, not permission.
3. **Dependency — what does it need to perform a function?** Examples: a service, table, transport, local object, power, or a human decision. A dependency does not grant authority over its provider.
4. **Privilege — what is it permitted to do here and now?** Privileges are scoped, granted by an authorized policy authority, auditable, and revocable. A participant does not gain privileges because it is capable, connected, identified, owned, or has downloaded a file.

**Human attention** is a separate control input: explicit consent, confirmation, supervision, or a decision by an authorized person. It is not a technical dependency and is not required for every routine operation. It is required where policy marks an action as consequential, ambiguous, destructive, privacy-sensitive, or authority-changing.

## Participants are roles, not ranks

Canoe may encounter people using phones, tablets, computers, or assistive devices; children and supervised participants; appliances and smart-home devices; watches, wearables, sensors, and embedded controllers; gateways, routers, servers, and infrastructure services; and software agents.

Do not encode these as first-class and second-class identities. A participant has one or more roles and a relationship context. A child's profile may have broad read/discovery privileges and tightly scoped creation privileges, while destructive infrastructure actions remain unavailable. A gateway service may enforce network policy but cannot claim a person's identity or approve its own privilege escalation.

Human ownership is a relationship with explicit scope, not automatic root permission. Delegation names the grantor, grantee, rights, scope, expiry/review condition, and revocation path. A phone may be associated with a person, a watch with that phone, and a sensor with the watch without collapsing all three identities into one.

## Human attention and protected operations

Routine, low-risk functions should work without repeatedly interrupting a person: local discovery, reading public local information, checking service health, and receiving permitted status updates.

Require an appropriate human or governance decision before deleting or replacing core services, system tables, or gateway configuration; changing network-wide policy; granting, expanding, or delegating privileges; exporting sensitive participant data; installing or enabling executable code or privileged adapters; or taking actions affecting other participants beyond the current device's scope.

When a human is absent, follow pre-authorized autonomous policy: continue safe routine work, queue actions requiring attention, and refuse or defer actions outside the granted scope. Absence of a human is not permission to improvise or silently elevate machine authority.

A child-safe or guest profile is a policy bundle, not a different protocol identity. It can expose useful local resources while protecting system-critical controls. Essential services need protected ownership, recovery paths, and policy-controlled change procedures; no ordinary participant or downloaded object can remove them.

## Identity and capability resolution

Use the least invasive evidence sufficient for the requested operation:

1. **DISCOVERED** — a participant or service was observed.
2. **DESCRIBED** — supported protocol and capability claims were parsed.
3. **IDENTIFIED** — an identity claim was verified to the level required by policy.
4. **ASSOCIATED** — an authorized owner, operator, parent, organization, or gateway relationship was recorded.
5. **AUTHORIZED** — a policy decision granted a specific privilege scope.
6. **PRESENT** — the participant is currently reachable or has an active session.

Presence is independent from identity and authorization. A reachable participant can be unidentified and unauthorized. An authorized participant can be temporarily offline. Preserve these states separately.

Do not fingerprint devices invasively. Prefer explicit protocol negotiation, declared capabilities, local enrollment, and verifiable identity assertions. Treat network metadata as expiring observations, not permanent identity.

## Deterministic table model

Keep descriptive complexity in local registries and deterministic tables rather than enlarging the VCF wire frame.

| Registry | Purpose | Minimum record concepts |
|---|---|---|
| IDENTITY | Participant/service identity | identity_ref, kind, issuer, proof_ref, status, provenance |
| CAPABILITY | Technical abilities | subject_ref, capability_id, version, limits, evidence_ref |
| PROTOCOL | Supported interfaces | subject_ref, protocol_id, version, transport_ref |
| DEPENDENCY | Required resources | consumer_ref, provider_ref, resource_ref, required/optional, failure behavior |
| RELATIONSHIP | Ownership and delegation | subject_ref, related_ref, relation, grantor_ref, scope_ref, status |
| PRIVILEGE | Allowed actions | subject_ref, action_id, resource_scope, conditions, expiry, grantor_ref, revocation_ref |
| ATTENTION | Human decision records | action_ref, decision-maker, decision, scope, timestamp, rationale_ref |
| PRESENCE | Current observations | subject_ref, gateway_ref, transport_ref, reachability, session_state, observed_at, expires_at |

These are logical registry names, not a mandate for eight independent databases or new wire opcodes. Implement them using existing table/object conventions and stable references. Avoid duplicating Venice Oracle governance records: Canoe consumes authority assertions from the Oracle boundary where available. Oscar may provide machine/resource capability profiles; it does not independently grant network privileges.

## Canoe Depot — local repository and provisioning

The Depot is a local catalogue of resources a participant can inspect and acquire while connected to the local network. It can hold table and dictionary objects; UI/resource bundles and documentation; protocol profiles and adapter descriptions; offline content and service manifests; and firmware or executable packages only when a separate installation policy explicitly permits them.

The same catalogue is presented according to participant capability. A phone may receive a rich catalogue; a watch may receive a compact status profile; a constrained controller may receive a bounded binary table. This is compatibility adaptation, not a different trust class.

### Object lifecycle

**DISCOVERED → DESCRIBED → VALIDATED → ACQUIRED → REGISTERED → ENABLED**

- **DISCOVERED:** an object reference is listed.
- **DESCRIBED:** type, version, size, dependencies, and intended use are known.
- **VALIDATED:** length, digest, format, compatibility, provenance, and policy checks pass.
- **ACQUIRED:** bytes are stored locally.
- **REGISTERED:** the object is indexed and linked to its owner/source and dependency records.
- **ENABLED:** a separate policy decision permits the object to participate in an active function.

Acquisition is not execution. Registration is not authorization. A valid digest proves that bytes match an expected digest; it does not prove who published them or whether they are safe. Executable objects require stronger provenance, explicit privilege checks, resource limits, and isolation appropriate to the runtime. Unknown or incompatible objects remain inspectable as metadata or are refused; they are not auto-run.

## Protected system resources

The gateway operator's essential services, recovery mechanisms, trust roots, policy tables, and update path must not be deletable by ordinary participants. Use protected resource ownership and explicit administrative roles; least-privilege service identities; staged updates and rollback/recovery; authenticated administrative assertions where required; audit records for policy and protected-resource changes; and fail-safe behavior when the authority service is unavailable.

Do not make a single browser UI the security boundary. The gateway enforces network and service privileges. Canoe presents available choices and policy results; it cannot grant itself network access by changing client-side state.

## Arrival and participation flow

1. A device joins or is observed by a supported gateway/transport.
2. The gateway exposes the local Canoe portal and permitted local discovery resources.
3. The resolver records presence and gathers bounded protocol/capability descriptions.
4. Identity is verified only as strongly as the requested operation requires.
5. Ownership, supervision, or delegation relationships are established when applicable.
6. The policy authority grants narrow privileges; attention is requested only for protected decisions.
7. The Depot offers compatible objects and resources.
8. Acquired objects are validated and registered; enabling them remains a separate decision.
9. The same Canoe portal remains available after internet authorization, subject to gateway routing and policy.

The captive-portal OS mini-browser is only an arrival surface. Canoe must not assume it can force that mini-browser to remain open after the operating system closes it. The gateway's stable local portal address remains the continuing entry point.

## Failure and absence behavior

- Unknown identity: allow only the explicitly public/local discovery surface.
- Missing dependency: report or defer the dependent function; do not broaden privileges.
- Missing human attention: queue, defer, or refuse the protected action.
- Oracle/policy authority unavailable: preserve safe read-only/local functions; do not invent grants.
- Gateway restart: reconstruct state from durable registries and revalidate expiring presence/session observations.
- Invalid object: quarantine or refuse; never enable it.
- Revoked privilege: stop the affected action and record the revocation result.

## Project boundaries

- **Canoe:** persistent local portal, participant experience, identity/capability presentation, Depot UI and local object lifecycle.
- **Gateway backend (openNDS/uspot/platform adapter):** captive access, session enforcement, network policy, and local service exposure.
- **RP13 / VCF:** compact transport representation; existing wire profile remains unchanged.
- **LWeb:** resource navigation and rendering above transports.
- **R-LINK:** transport routing and delivery observations.
- **Venice Oracle:** federation, authority assertions, governance decisions, and provenance.
- **Oscar:** machine/resource descriptions, capability profiles, and assignment inputs.

No project should duplicate another project's authority source. Adapters translate between interfaces; they do not silently merge identities or trust domains.

## Implementation order

1. Define versioned local record schemas and lifecycle enums (no wire changes).
2. Implement a read-only identity/capability resolver over gateway observations.
3. Add relationship and privilege evaluation as a policy adapter, with DENY and DEFER as first-class outcomes.
4. Add Depot catalogue and object validation; keep acquisition separate from enabling.
5. Add human-attention gates for protected operations and durable audit records.
6. Integrate gateway enforcement and Oracle/Oscar adapters only through narrow, documented interfaces.
7. Add automated fixtures for unknown devices, child/guest profiles, autonomous devices, missing human approval, revoked grants, corrupt objects, and gateway restart.

## Non-goals

- No invasive device fingerprinting.
- No automatic privilege from connectivity, ownership, identity, capability, or download.
- No machine-wide first/second-class ranking.
- No client-side-only security or policy enforcement.
- No new VCF opcode or larger wire frame for this model.
- No requirement that every routine operation ask a human.
- No claim that the portal itself replaces a browser engine, operating system, gateway firewall, or governance authority.
