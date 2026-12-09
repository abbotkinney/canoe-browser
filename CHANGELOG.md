# Changelog

Compatibility-affecting changes are recorded with the frozen baseline hash they extend. The baseline is the exact prior repository commit, not a moving branch name.

## 2026-12-09 — Experimental offline-page transfer over VCF/UDP

- **Compatibility:** Adds experimental VCF message kinds `0x71` OFFER, `0x72` CHUNK, `0x73` FINISH, and `0x74` ACK on UDP port `39015`. Existing benchmark DATA/ACK kinds and UDP port `39013` are unchanged.
- **Wire profile:** Retains the 13-byte VCF frame header. Transfer payload prefix is a 128-bit transfer UUID followed by a signed 32-bit sequence number; OFFER carries archive length, fixed chunk size, title, source URL, and SHA-256 digest. Chunks are at most 1000 bytes.
- **Reliability and limits:** Stop-and-wait acknowledgements with up to five send attempts; one receiver transfer at a time; 20 MiB maximum archive; receiver Activity must remain open.
- **Integrity/security:** SHA-256 is used only to detect accidental corruption. No encryption, authentication, key exchange, or sender identity proof is added.
- **Pointer semantics:** Receiver assigns a new local UUID after successful verification. A sender's `canoe://offline/<id>` remains local to the sender; the receiver's archive has its own local pointer.
- **Frozen previous baseline:** `c8bc69296578d8274a087b669bb329567e5ee92e`
- **Reason:** Establish the exact prior VCF/UDP + offline archive implementation that this experimental message-kind extension builds upon.
- **Validation:** CI build and automated tests are required for this change; two-device transfer, packet-loss, and WAN-disconnected behavior require physical-device testing.
