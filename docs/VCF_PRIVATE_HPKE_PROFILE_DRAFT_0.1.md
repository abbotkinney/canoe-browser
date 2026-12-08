# VCF PRIVATE HPKE Profile Draft 0.1

**Status:** concrete cryptographic profile proposal for review. Not ratified and not production-ready.
**Depends on:** VCF Security Profiles Draft 0.1 and VCF 13-byte Wire Profile Draft 0.2.
**Scope:** Canoe Browser only. No other repository or deployed peer is changed.

## 1. Decision

The first PRIVATE message profile uses **HPKE Auth mode** as specified by RFC 9180:

| Component | Selection | HPKE ID |
|---|---|---:|
| KEM | DHKEM(X25519, HKDF-SHA256) | 0x0020 |
| KDF | HKDF-SHA256 | 0x0001 |
| AEAD | ChaCha20-Poly1305 | 0x0003 |
| Mode | Auth | 0x02 |

This provides a fresh encapsulated secret per message, recipient confidentiality, and cryptographic proof to the recipient that the sender possessed the configured sender static private key. It uses a standard HPKE construction and published test vectors; Canoe defines only the application binding and envelope below.

**Important limitations:**
- HPKE Auth mode does not prove a human identity by itself. It proves possession of a private key whose identity binding must be verified separately.
- The sender must obtain and verify the intended recipient's public-key binding. The recipient key ID in an envelope is not proof that the key belongs to the intended person.
- HPKE Auth mode does not provide forward secrecy against later compromise of the recipient's long-term private key. Recorded messages encrypted to that key may then be decryptable. Key rotation and revocation reduce exposure but do not retroactively create forward secrecy.
- This is a one-message context, not a persistent chat session or a group protocol. Group messaging and forward-secret interactive sessions need separate profiles and review.
- The outer VCF header and routing metadata remain visible.

Do not replace this profile with a home-grown DH, KDF, cipher, nonce scheme, or signature format.

## 2. Key establishment and trust

For each message:

1. The recipient has a long-term HPKE recipient key pair for the exact suite above. The private key is stored in platform secure storage where available and never exported in logs or frames.
2. The sender has a long-term X25519 static authentication key pair. Its public key is bound to a sender identity through an explicitly trusted method: a verified fingerprint exchange, a trusted directory/credential, or a preconfigured trust relationship.
3. The sender obtains the recipient public key and verifies its binding to the intended recipient before encrypting. A key ID lookup alone is insufficient.
4. The sender creates a fresh HPKE Auth sender context using RFC 9180 SetupAuthS(pkR, info, skS). Fresh cryptographic randomness MUST be used for every encapsulation.
5. The sender seals exactly one application plaintext with sequence number 0 and the VCF associated data defined below, then discards the HPKE context.
6. The recipient selects its private key using the recipient key ID, validates the sender key ID against its trusted sender-key binding, creates the matching Auth receiver context using SetupAuthR(enc, skR, info, pkS), and opens sequence number 0.
7. The recipient releases no plaintext until HPKE authentication succeeds and all envelope policy checks pass.

A receiver MUST reject an unknown, revoked, expired, or untrusted sender key. A sender MUST reject an unknown, revoked, expired, or unverified recipient key. Trust-on-first-use MAY be offered as an explicitly labeled policy, but MUST NOT be described as independently verified identity.

## 3. Key identifiers

For this draft, key IDs are:

**key_id = SHA-256(raw_X25519_public_key)[0..16]**

That is the first 16 bytes of SHA-256 over the 32-byte raw public key. IDs are opaque lookup hints, not secrets and not certificates. Implementations MUST compare the full stored public key and trust binding after lookup; a matching 128-bit truncated identifier alone is not sufficient to establish identity.

Public keys and trust bindings are distributed through an out-of-band verified exchange or a separately specified trusted directory. This draft does not define a public-key directory, certificate authority, social recovery system, or account identity service.

## 4. PRIVATE envelope

The envelope is carried as an opaque application payload by a carrier that explicitly supports opaque payload bytes. Do not assume that an existing Chirp BLOB/BLOB_CHUNK schema can be replaced by this envelope without an adapter specification; fragmentation and reassembly must preserve the complete envelope and the associated VCF header context.

All envelope integers are unsigned big-endian. This does not change the VCF fixed header, whose subject hash remains little-endian.

| Field | Width | Required value / meaning |
|---|---:|---|
| magic | 4 | ASCII VCP1 |
| envelope_version | 1 | 0x01 |
| profile_id | 1 | 0x01 = PRIVATE-HPKE-AUTH-1 in this draft |
| kem_id | 2 | 0x0020 |
| kdf_id | 2 | 0x0001 |
| aead_id | 2 | 0x0003 |
| recipient_key_id | 16 | key ID of selected recipient public key |
| sender_key_id | 16 | key ID of configured sender authentication public key |
| message_id | 16 | fresh CSPRNG-generated unique message identifier |
| issued_at | 8 | Unix seconds, unsigned big-endian |
| expires_at | 8 | Unix seconds, unsigned big-endian; strictly greater than issued_at |
| enc | 32 | HPKE encapsulated key from AuthEncap |
| ciphertext_length | 4 | ciphertext length in bytes, including the 16-byte AEAD tag |
| ciphertext | variable | HPKE ciphertext and authentication tag |

The fixed prefix through ciphertext_length is **112 bytes**. The minimum complete envelope is 128 bytes (empty plaintext plus the 16-byte tag). Parsers MUST reject truncated prefixes, wrong magic/version/profile/suite, unexpected key ID lengths, invalid timestamps, length overflow, trailing bytes, and ciphertext shorter than the AEAD tag. Implementations MUST enforce the carrier's maximum payload before allocating memory.

The message_id MUST be generated from a cryptographically secure random source. The issued_at and expires_at values are authenticated, not trusted merely because they are parseable. For this first profile, lifetime MUST be greater than zero and no more than 30 days. Receivers SHOULD allow no more than five minutes of clock skew and MUST reject expired messages. SOS requires a separately defined shorter lifetime and policy.

## 5. HPKE context binding

The exact HPKE info value is the concatenation:

**ASCII("VCF-PRIVATE-1") || I2OSP(kem_id,2) || I2OSP(kdf_id,2) || I2OSP(aead_id,2) || recipient_key_id || sender_key_id**

The HPKE aad value is:

**vcf_fixed_header_13_bytes || envelope_prefix_112_bytes**

The envelope prefix includes every field from magic through ciphertext_length, including enc, message ID, timestamps, key IDs, and suite IDs. The 13-byte header is the exact serialized VCF header associated with this logical message. A transport adapter MUST preserve that exact header context across fragmentation/reassembly. If the transport cannot preserve it, the adapter MUST define an equivalent canonical header binding before use; it MUST NOT silently omit the binding.

The HPKE context is used for exactly one Seal(0, plaintext, aad) operation. Sequence number 0 is used because a fresh encapsulation and fresh HPKE context are created for every message. The context MUST NOT be reused for a second plaintext. The sender MUST NOT reuse encapsulation randomness. The ciphertext length is plaintext length plus 16 bytes for this suite.

## 6. Replay and delivery rules

After successful authentication and timestamp validation, the receiver checks a durable replay ledger keyed by:

**(sender_key_id, message_id)**

- If the pair has already been accepted, reject the duplicate and do not deliver it again.
- Record the pair atomically with acceptance before exposing the plaintext to the application.
- Retain the replay record until at least expires_at plus the allowed clock-skew interval.
- If replay state is unavailable or cannot be durably updated, fail closed for PRIVATE delivery rather than accepting a potentially replayed message.
- A message that fails authentication MUST NOT consume the message ID as an accepted message.
- Retransmission MUST resend the identical envelope bytes. A sender retry MUST NOT create a second message with the same message ID but different ciphertext.

This prevents duplicate delivery within the defined retention window. It does not prevent an attacker from delaying a valid message until it expires; timestamps and expiry bound that risk.

## 7. Downgrade resistance

An absent or malformed VCP1 envelope MUST NOT automatically mean OPEN.

The application MUST maintain an authenticated, explicit expectation for the message/conversation security profile (for example, a pinned PRIVATE-required peer policy or an authenticated conversation setup). When that context says PRIVATE is required:
- plaintext, an OPEN marker, an unknown envelope, or a missing envelope MUST be rejected as a downgrade;
- malformed or undecryptable PRIVATE envelopes MUST be rejected, not rendered as plaintext;
- the sender MUST NOT retry as OPEN automatically;
- an explicit user action may start a separate OPEN message after a clear warning, but it MUST NOT alter the PRIVATE-required context.

A standalone untrusted packet cannot prove that an attacker did not strip a PRIVATE marker if no trusted context says PRIVATE was expected. Therefore this draft does not claim downgrade resistance for unsolicited one-shot messages without an authenticated security expectation. This limitation MUST be visible in implementation documentation.

The VCF_CAPABILITIES frame alone is not authenticated negotiation and MUST NOT authorize PRIVATE. Suite/profile support is only a capability statement; trusted key binding and authenticated policy are separate requirements.

## 8. Failure behavior

Any failure in suite selection, key lookup, trust validation, HPKE authentication, timestamp validation, replay checking, or envelope parsing MUST produce a non-delivery result. No plaintext is released on partial success. Error messages shown to users SHOULD distinguish:
- recipient key unavailable/unverified;
- sender key unknown/revoked;
- expired message;
- duplicate/replayed message;
- malformed envelope;
- authentication/decryption failure;
- secure storage or replay-state failure.

Logs and telemetry MUST NOT include private keys, plaintext, full ciphertext, recovery secrets, or sensitive key material. They SHOULD record only bounded error codes and non-sensitive timing/state information.

## 9. Test vectors and conformance

The file prototype/vcf-private-hpke-test-vectors-draft-0.1.json contains:
- a deterministic profile-binding encryption vector with test-only key material;
- tamper cases for header, envelope metadata, and ciphertext;
- replay and expiry policy cases;
- downgrade policy cases.

The cryptographic construction MUST also pass the official RFC 9180 Appendix A test vectors for the selected Auth-mode suite. The VCF-specific vector is not a replacement for the RFC vectors. An independent implementation MUST reproduce the same ciphertext and reject all negative cases before interoperability is claimed.

Test-only private keys in the vector file are public test fixtures. They MUST NEVER be used in production.

## 10. Security review and implementation gates

Before implementation is called production-ready:

1. Independently reproduce the VCF-specific vector using a second HPKE implementation.
2. Pass the RFC 9180 official vectors for the selected suite and Auth mode.
3. Add tests for wrong sender key, wrong recipient key, wrong suite, malformed length, tag corruption, header mutation, subject-hash mutation, expiry, clock skew, duplicate message ID, replay-state failure, stripped envelope under PRIVATE-required policy, and automatic downgrade attempts.
4. Review secure key storage, key rotation, revocation, backup, device migration, and device-loss behavior on each target platform.
5. Review payload size, fragmentation, reassembly, retransmission, and adapter behavior on each transport.
6. Obtain independent cryptographic and protocol review before enabling PRIVATE by default or making security claims.

**Implementation status:** specification and deterministic test fixture only. Canoe Browser does not yet implement HPKE, key storage, trusted key distribution, replay protection, or encrypted messaging. OPEN remains the implemented/default design lane; PRIVATE must not be advertised as operational.
