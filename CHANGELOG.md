# Changelog

Compatibility-affecting changes are recorded with the frozen baseline hash they extend. The baseline is the exact prior repository commit, not a moving branch name.

## 2026-12-09 — Experimental offline-page transfer over VCF/UDP

- **Compatibility:** Adds experimental VCF message kinds `0x71` OFFER, `0x72` CHUNK, `0x73` FINISH, and `0x74` ACK on UDP port `39015`. Existing benchmark DATA/ACK kinds and UDP port `39013` are unchanged.
- **Wire profile:** Retains the 13-byte VCF frame header. Transfer payload prefix is a 128-bit transfer UUID followed by a signed 32-bit sequence number; OFFER carries archive length, fixed chunk size, title, source URL, and SHA-256 digest. Chunks are at most 1000 bytes.
- **Reliability and limits:** Stop-and-wait acknowledgements with up to five send attempts; one receiver transfer at a time; 20 MiB maximum archive; receiver Activity must remain open.
- **Integrity/security:** SHA-256 detects accidental corruption only. No encryption, authentication, key exchange, or sender identity proof is added.
- **Pointer semantics:** Receiver assigns a new local UUID after successful verification. A sender's `canoe://offline/<id>` remains local to the sender; the receiver's archive has its own local pointer.
- **Frozen previous baseline:** `c8bc69296578d8274a087b669bb329567e5ee92e`
- **Validation:** CI and user-confirmed two-device transfer/offline reading. Packet-loss behavior remains untested.

## 2026-12-09 — Browser peer discovery for offline-page sending

- **Compatibility:** No VCF frame, beacon, message-kind, or UDP-port changes. Reuses CNOD v1 presence beacon on UDP port `39014`; page transfer remains on UDP port `39015`.
- **Discovery flow:** Canoe Browser starts/reuses the foreground LAN node, displays peers seen within the existing 15-second online window, and receives peer-list updates.
- **Transfer flow:** SEND PAGE offers discovered peers by name and LAN address. It uses fixed page-transfer port `39015`; beacon data port `39013` remains the benchmark listener.
- **Fallback:** Manual LAN-IP entry remains available if broadcast discovery is unavailable or blocked.
- **Security:** Discovery metadata and page transfer remain plaintext and unauthenticated, per V1 direction.
- **Frozen previous baseline:** `eab0b5778ce40c2167c72c7380b041b2982439aa`
- **Validation:** Android CI passed for commit `957aef983425aaf875f0fdc13b5f9d4b47328878` (run [48392623049](https://github.com/abbotkinney/canoe-browser/actions/runs/48392623049)). User physically confirmed nearby discovery, recipient selection, transfer, and offline reading on two Android phones. Packet-loss behavior remains untested.

## 2026-12-09 — Experimental receiver-readiness beacon

- Adds experimental VCF kind `0x75` on UDP port `39016` to announce READY / NOT READY independently of CNOD peer presence and the page-transfer listener.
- Receiver sends a plaintext heartbeat while RECEIVE PAGE is active; nearby browsers display READY TO RECEIVE and sort ready peers first in the recipient chooser.
- Existing CNOD v1 beacon format, 13-byte VCF header, page-transfer kinds `0x71`–`0x74`, and transfer port `39015` remain unchanged.
- **Validation:** Android CI passed for the PR head (run [48393983384](https://github.com/abbotkinney/canoe-browser/actions/runs/48393983384)). User physically confirmed on two phones that receiver readiness is advertised and the page-transfer flow works. Packet-loss behavior and readiness expiry under abrupt process termination remain untested.
