# VCF PRIVATE HPKE Profile Draft 0.1 — Deferred Research

**Status:** archived design proposal; explicitly deferred and excluded from Canoe V1. Not ratified, implemented, or production-ready.
**Depends on:** VCF 13-byte Wire Profile Draft 0.2.
**Scope:** Canoe Browser research only. No other repository or deployed peer is changed.

> **V1 decision:** Canoe's canonical V1 transport is OPEN and plaintext: the 13-byte VCF header followed directly by application payload. This HPKE envelope is not used by V1, is not required for participation, and must not be added to ordinary V1 packets. This document is retained as a technical research record only.

## 1. Research proposal

The proposed optional PRIVATE message profile uses **HPKE Auth mode** as specified by RFC 9180:

| Component | Selection | HPKE ID |
|---|---|---:|
| KEM | DHKEM(X25519, HKDF-SHA256) | 0x0020 |
| KDF | HKDF-SHA256 | 0x0001 |
| AEAD | ChaCha20-Poly1305 | 0x0003 |
| Mode | Auth | 0x02 |

This proposal was explored for a possible future protected application lane. It is not a Canoe V1 feature or requirement.

**Known limitations:**
- HPKE Auth mode does not prove a human identity by itself. It proves possession of a private key whose identity binding must be verified separately.
- The sender must obtain and verify the intended recipient's public-key binding. The recipient key ID in an envelope is not proof that the key belongs to the intended person.
- HPKE Auth mode does not provide forward secrecy against later compromise of the recipient's long-term private key. Recorded messages encrypted to that key may then be decryptable.
- This is a one-message context, not a persistent chat session or a group protocol.
- The outer VCF header and routing metadata remain visible.

Do not interpret this proposal as a recommendation to add cryptography to the V1 packet path.

## 2. Retained envelope research

The remainder of this document records the previously explored VCP1 envelope, key binding, associated-data, replay, expiry, and failure rules. These details are non-normative historical research only. They are not interoperable V1 requirements and must not be implemented as part of the basic OPEN transport.

The proposed suite, key establishment, key identifiers, 112-byte envelope prefix, HPKE context binding, replay ledger, and downgrade rules from the original draft are intentionally deferred. The original deterministic test fixture is retained at [vcf-private-hpke-test-vectors-draft-0.1.json](../prototype/vcf-private-hpke-test-vectors-draft-0.1.json). Its checks were local and have not been independently cross-validated against a second HPKE implementation and official RFC 9180 Auth-mode vectors.

If this research is ever revived, it must first receive a separate explicit product decision, independent implementation/vector validation, threat-model review, and security review. No private keys, credentials, or test fixture keys belong in production.
