# VCF Security and Exposure Model — V1 Decision

**Status:** V1 architecture decision for Canoe Browser. The V1 transport is OPEN and unencrypted. This document supersedes earlier proposals that described PRIVATE and SOS as active VCF profiles.
**Scope:** Canoe Browser's Venetian Common Frame (VCF) proposal only. No change to the 13-byte fixed header or proposed message-kind values.

## 1. Canonical V1 decision

**OPEN plaintext transport is the only V1 baseline.** Ordinary V1 packets use the existing 13-byte VCF header followed directly by the application payload. There is no V1 encryption envelope, key exchange, mandatory cryptographic identity, signature, or cryptographic negotiation.

This is a deliberate resource and usability decision for simple communication and heterogeneous low-bandwidth transports. It avoids per-message cryptographic overhead, key provisioning, trust-directory dependencies, and implementation complexity in the basic transport path.

OPEN means observable, not trustworthy:
- Payloads and routing metadata may be read by nearby participants, relays, transport operators, or other observers.
- A source/destination byte is a routing label or claim, not proof of human or device identity.
- CRCs/checksums can detect accidental corruption; they do not authenticate a sender or prevent deliberate modification.
- The subject hash is a compact lookup key, not a cryptographic digest, secret, or authentication token.
- Implementations must not describe OPEN messages as confidential, authenticated, or tamper-proof.

Canoe should make exposure understandable without shaming privacy choices. A person may have legitimate reasons to keep some information private. The product decision is that encryption is not imposed on ordinary V1 transport participation; it is not a judgment about people who choose privacy.

## 2. V1 packet and operational requirements

- Preserve the fixed 13-byte header and all current field offsets and message-kind proposals.
- Carry ordinary payload bytes directly after byte 12.
- Do not prepend the VCP1 envelope or any mandatory cryptographic metadata.
- Do not require user/device key generation, identity enrollment, certificates, or a trusted key directory.
- Optional transport checksums are allowed where the medium benefits from accidental-error detection.
- Parsers must validate frame length, payload bounds, supported message kinds, and field encodings before processing.
- Implementations should apply rate limits, bounded queues, packet-size limits, expiry, duplicate suppression, and abuse controls appropriate to the transport.
- Logs and telemetry should avoid collecting message content unnecessarily; open transport does not justify indiscriminate collection.
- User interfaces must explain that messages and routing metadata may be observable on shared or untrusted networks.

These controls improve robustness and operational behavior; they do not turn OPEN traffic into authenticated or confidential traffic.

## 3. Deferred research: PRIVATE and SOS

Earlier drafts explored an optional PRIVATE lane using HPKE and a protected SOS message class. Those ideas are **not part of V1**, are not implemented, and are not prerequisites for the open transport.

The following files are retained as non-normative research artifacts:
- [VCF PRIVATE HPKE Profile Draft 0.1](VCF_PRIVATE_HPKE_PROFILE_DRAFT_0.1.md)
- [PRIVATE HPKE deterministic test vectors](../prototype/vcf-private-hpke-test-vectors-draft-0.1.json)

They must not be interpreted as a V1 feature commitment, an implemented capability, or a requirement for peers. The HPKE envelope must not be inserted into ordinary V1 payloads. A future protected communication feature would require a separate product decision, interoperable implementation, threat model, user-consent model, and independent security review. The retained HPKE proposal has known limitations, including no forward secrecy against later compromise of the recipient's long-term key.

SOS is likewise deferred. V1 does not claim protected emergency delivery, priority delivery, authenticated emergency origin, or guaranteed reachability. A future emergency feature must be specified and tested separately; it must not silently transform ordinary V1 packets or promise delivery the network cannot provide.

## 4. What openness does and does not promise

| Property | V1 behavior |
|---|---|
| Payload confidentiality | None; payload is plaintext |
| Routing metadata confidentiality | None; routing fields are observable |
| Sender authentication | None at VCF layer |
| Cryptographic integrity | None at VCF layer |
| Accidental corruption detection | Optional transport CRC/checksum |
| Authorization | Deployment/application policy, not implied by a packet |
| Availability/delivery | Best effort according to transport; no guarantee |
| Participation | No mandatory cryptographic identity or key setup |

An application that handles sensitive material must make its own risk and consent decisions. It must not assume that a transport checksum, obscure locator, or source byte provides privacy or authenticity.

## 5. Ratification and future changes

The V1 baseline is intentionally narrow: small, inspectable, plaintext packets with clear exposure semantics. Reconsidering an optional protected lane is a future scope decision, not a reason to complicate the base packet format now.

Before any future protected lane is adopted, it must have:
1. an explicit user/product requirement and clearly bounded use case;
2. a reviewed threat model and clear distinction between confidentiality, authenticity, integrity, and identity;
3. a standard, interoperable cryptographic protocol and independently verified test vectors;
4. explicit key verification, rotation, revocation, recovery, and device-loss behavior;
5. replay, downgrade, expiry, fragmentation, and failure tests;
6. a clear UI and consent model, with no silent downgrade;
7. independent review before production claims.

**Implementation status:** V1 OPEN/plaintext is an architecture decision, not evidence of a deployed network. The current repository's codec and peer simulations remain local prototypes; no live multi-machine transport is claimed.
