# VCF Security Profiles Draft 0.1

**Status:** design proposal for review; not ratified and not a claim of implemented cryptography.
**Scope:** Canoe Browser's Venetian Common Frame (VCF) proposal only. This document does not change the 13-byte fixed header or assign new message-kind values.

## 1. Design principle

**Open by default. Optional privacy. Reachability first.**

VCF is intended to let compatible participants discover, locate, exchange, and route information across heterogeneous transports. Ordinary communication should not require identity enrollment, key exchange, or encryption setup merely to participate.

This is an explicit usability and interoperability choice, not a claim that open traffic is private or safe from observation. On a shared radio, LAN, Wi-Fi, workplace network, relay, or other observable transport, participants and infrastructure may be able to inspect traffic and metadata. Implementations MUST tell users when a message is sent in the OPEN profile.

Security properties are independent dimensions:

- **Visibility:** who can observe payload and routing metadata.
- **Confidentiality:** whether payload contents are encrypted for intended recipients.
- **Integrity:** whether unauthorized modification can be detected cryptographically.
- **Authenticity:** whether the sender can be cryptographically verified.
- **Authorization:** whether a recipient or action is permitted.
- **Availability:** whether a message can actually reach a peer. Encryption does not guarantee delivery.

A profile MUST state which properties it provides. The word "secure" MUST NOT be used as a blanket description for OPEN traffic.

## 2. Profiles

### 2.1 OPEN — default

OPEN is the default for ordinary announcements, inquiries, locators, public messages, and content explicitly sent as open.

- No payload encryption is required.
- No user identity enrollment or cryptographic key exchange is required merely to join or communicate.
- Payloads and routing metadata MUST be treated as observable by participants and potentially by transport operators or nearby observers.
- Receivers MAY apply local abuse controls, rate limits, content restrictions, and transport authorization without turning those controls into a global identity requirement.
- Transport-level framing checks, length checks, CRCs, or checksums MAY be used where appropriate. These detect accidental corruption; they do not prove sender identity or resist a malicious modifier.
- Applications MUST NOT imply cryptographic confidentiality, authenticated origin, or tamper-proof delivery for OPEN messages.

OPEN is intentionally lightweight and should remain interoperable with peers that do not implement optional cryptographic profiles.

### 2.2 PRIVATE — opt-in protected communication

PRIVATE is an explicit user- or application-selected lane for communications whose participants require confidentiality and authenticated integrity.

A conforming PRIVATE implementation MUST:

1. Establish keys and peer authentication using a reviewed, documented protocol or a trusted out-of-band mechanism. It MUST NOT invent a key exchange or cryptographic primitive.
2. Encrypt the protected payload end-to-end between the intended endpoints. Relays and ordinary transport intermediaries MUST NOT need plaintext access.
3. Authenticate the protected payload so modification is detected.
4. Bind the protected envelope to its protocol version, profile identifier, relevant message context, and subject/exchange context to prevent cross-protocol or cross-message substitution.
5. Use unique nonces/sequence values as required by the selected authenticated-encryption suite; nonce reuse under a key MUST be prevented.
6. Define key rotation, expiration, revocation, device loss, and recovery behavior.
7. Expose peer/key verification state and failures to the user. "Encrypted" MUST NOT be presented as "verified identity" unless identity verification actually occurred.

PRIVATE is opt-in. A sender MUST NOT silently downgrade a PRIVATE conversation or message to OPEN because negotiation, key retrieval, or encryption fails. The sender may ask the user to explicitly resend as OPEN, clearly warning that the content and metadata will be observable. A receiver MUST NOT reinterpret a failed or undecryptable PRIVATE envelope as ordinary OPEN content.

Routing fields and other outer-frame metadata may remain visible so that the network can route traffic. PRIVATE therefore protects payload contents, not necessarily who is communicating, when, how often, message size, destination, or subject hash. Implementations SHOULD minimize unnecessary metadata and document what remains exposed.

### 2.3 SOS — protected emergency message class

SOS is a distinct message class for emergency communications, not a general-purpose shortcut around user consent or access control.

SOS MUST use a protected profile providing:
- payload confidentiality for designated recipients;
- authenticated integrity and authenticated origin under the deployment's stated trust model;
- anti-replay protection, including freshness/sequence or equivalent bounded replay state;
- explicit key provisioning, rotation, expiry, and revocation policy;
- minimal practical disclosure of sensitive payload and routing metadata.

If the required protection cannot be established, an implementation MUST NOT silently send the SOS payload in OPEN. It MUST report the protection failure and offer only clearly labeled, user-authorized alternatives. A deployment may define a separately consented, minimal unencrypted distress beacon, but it is a different message type/profile and MUST be visibly distinguished from protected SOS; it is not a downgrade.

SOS priority is an application/transport policy, not a cryptographic property. A deployment SHOULD define bounded queue priority, retry/expiry, acknowledgement semantics, and fallback transports. No implementation may promise delivery merely because a message is marked SOS. The UI MUST distinguish queued, transmitted, acknowledged, expired, and failed states where those states are known.

This draft defines SOS security requirements but does not define a new VCF message-kind number, emergency routing authority, or an integration with any separate "Independence Bridge" project.

## 3. Security profile registry and envelope metadata

Security selection MUST be represented as a profile/capability choice, not by changing the fixed 13-byte VCF header. Ordinary OPEN frames SHOULD NOT carry cryptographic fields or pay per-frame cryptographic overhead.

A future security-profile registry SHOULD define stable identifiers and versioned suite records. A protected message envelope or transport adapter may carry the following fields when required by the selected profile:

| Field | Purpose |
|---|---|
| `security_profile` | Stable profile identifier: OPEN, PRIVATE, SOS, or a registered future profile |
| `security_version` | Version of the envelope/profile encoding |
| `encryption_algorithm` | Registered authenticated-encryption suite identifier; not free-form algorithm negotiation |
| `key_id` | Opaque reference to the recipient key or key set; not secret material |
| `identity_method` | How the peer/key binding was established (or explicitly "none" for OPEN) |
| `integrity_method` | Authenticated-integrity mechanism supplied by the suite |
| `nonce` | Per-message nonce/sequence material required by the suite |
| `signature` | Optional signature bytes only where the selected profile requires a separate signature |

For authenticated-encryption suites, the authentication tag is part of the protected envelope and MUST be verified before plaintext is released. The profile registry MUST specify exact field encodings, lengths, canonicalization, associated data, and failure behavior before interoperable implementation.

Do not place raw private keys, passwords, recovery phrases, or long-lived bearer secrets in VCF frames, locators, capability advertisements, logs, or telemetry.

## 4. Negotiation and downgrade rules

- OPEN requires no security negotiation and remains the compatibility baseline.
- PRIVATE and SOS require explicit peer support and a mutually supported, policy-allowed profile/suite before protected payload transmission.
- Negotiation MUST be authenticated by the selected trust/bootstrap mechanism; an unauthenticated capability advertisement alone is not proof of peer identity or protection against downgrade.
- The negotiated result MUST be bound to the peer session/context and protected against modification or replay.
- If no acceptable common profile exists, PRIVATE fails closed; SOS fails closed for protected SOS. The implementation MUST NOT silently fall back to OPEN.
- A user may explicitly choose to start a separate OPEN message/conversation after a clear warning. That action MUST NOT change the existing PRIVATE/SOS context.
- OPEN peers remain able to exchange ordinary OPEN traffic even if they do not understand PRIVATE or SOS.

The VCF_CAPABILITIES frame described in the wire profile is not, by itself, cryptographic negotiation. A future capability extension may advertise profile identifiers and limits, but it MUST NOT imply that keys are established or that the peer is authenticated.

## 5. User experience and operational behavior

The user interface SHOULD make the selected lane legible without requiring users to understand cryptographic terminology:

- **OPEN:** visibly labeled open/public; warn that content and metadata may be observable.
- **PRIVATE:** visibly labeled private; show whether the peer/key is verified, unverified, expired, or unavailable.
- **SOS:** visibly labeled emergency/protected; show protection status and delivery state separately.

Do not use a padlock icon as proof of verified identity unless verification is complete. Explain metadata exposure in plain language. A user should be able to choose the simple OPEN path without being blocked by cryptographic setup, while never being misled about its exposure.

Implementations SHOULD avoid retaining plaintext PRIVATE/SOS payloads in logs, crash reports, analytics, or diagnostic exports. Telemetry SHOULD record state and error categories rather than message content or secrets.

## 6. Relationship to the 13-byte wire profile

This draft is additive and does not alter:
- the 13-byte header size or field offsets;
- the subject-hash semantics;
- ANNOUNCE / empty-payload INQUIRE / LOCATE behavior;
- proposed message-kind values 0x12–0x16;
- existing transport-specific content-transfer schemas.

The subject hash remains an opaque lookup key, not a cryptographic digest, authentication token, or encryption key. Content integrity for protected transfers MUST use the selected cryptographic profile's authenticated envelope and/or a separately specified cryptographic content digest.

A transport may add its own framing checksum for accidental errors. Such a checksum is not a replacement for authenticated integrity.

## 7. Open issues before ratification

1. Define and review a concrete interoperable PRIVATE suite and key-establishment profile using established cryptographic standards.
2. Define identity verification UX and the distinction between an encrypted session and a verified human/device identity.
3. Define exact envelope encoding, associated-data canonicalization, nonce construction, replay windows, and tag handling.
4. Define key rotation, revocation, device loss, recovery, and multi-device membership behavior.
5. Define the SOS recipient/trust model, priority, acknowledgements, expiry, queue behavior, and any minimal distress-beacon exception.
6. Define metadata minimization for each transport and explain unavoidable routing exposure.
7. Define capability advertisement for security profiles without treating unauthenticated capability data as trusted negotiation.
8. Add interoperable test vectors, negative tests, downgrade tests, replay tests, and independent cryptographic review before production use.

**Implementation status:** documentation proposal only. This draft does not implement encryption, key management, signatures, SOS delivery, or a live secure channel. Do not claim these capabilities are operational until independently implemented and tested.



## Concrete PRIVATE profile

The first concrete cryptographic profile is specified separately in [VCF PRIVATE HPKE Profile Draft 0.1](VCF_PRIVATE_HPKE_PROFILE_DRAFT_0.1.md). It selects RFC 9180 HPKE Auth mode with DHKEM(X25519, HKDF-SHA256), HKDF-SHA256, and ChaCha20-Poly1305. It defines key binding, the VCP1 envelope, header/metadata associated-data binding, message IDs, expiry, replay rejection, and downgrade policy. The corresponding deterministic fixture and policy cases are in [vcf-private-hpke-test-vectors-draft-0.1.json](../prototype/vcf-private-hpke-test-vectors-draft-0.1.json). This profile is still a proposal and does not provide forward secrecy against later compromise of the recipient's long-term key.
