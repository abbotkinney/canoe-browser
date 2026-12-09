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


## 2026-12-09 — Browser peer discovery for offline-page sending

- **Compatibility:** No VCF frame, beacon, message-kind, or UDP-port changes. Reuses the existing CNOD v1 presence beacon on UDP port `39014`; page transfer remains on UDP port `39015`.
- **Discovery flow:** Canoe Browser can start the existing foreground LAN node/discovery service, display peers seen within the existing 15-second online window, and receive peer-list updates while open.
- **Transfer flow:** SEND PAGE now offers discovered online peers by name and LAN address. It sends the existing page-transfer protocol to the fixed page-transfer port `39015`; the beacon's advertised data port `39013` remains the benchmark listener and is not mistakenly used for page archives.
- **Fallback:** Manual LAN-IP entry remains available when broadcast discovery is unavailable or blocked by the access point.
- **Security:** Discovery metadata and page transfer remain plaintext and unauthenticated, per the V1 direction.
- **Frozen previous baseline:** `eab0b5778ce40c2167c72c7380b041b2982439aa`
- **Validation:** CI build and unit tests passed for commit `957aef983425aaf875f0fdc13b5f9d4b47328878` (Actions run [48392623049](https://github.com/abbotkinney/canoe-browser/actions/runs/48392623049)). The user has now physically confirmed nearby discovery and discovered-recipient selection on two Android phones. Earlier manual-IP transfer and offline reading were also user-confirmed. Packet-loss behavior remains untested.


## 2026-12-09 — Experimental receiver-readiness beacon

- Adds experimental VCF kind `0x75` on UDP port `39016` to announce READY / NOT READY status independently of CNOD peer-presence beacons and the page-transfer listener.
- Receiver sends a plaintext heartbeat while RECEIVE PAGE is active; nearby browsers display READY TO RECEIVE and sort ready peers first in the recipient chooser.
- Existing CNOD v1 beacon format, 13-byte VCF header, page-transfer kinds `0x71`–`0x74`, and transfer port `39015` remain unchanged.
- **Validation:** code change submitted; CI and two-phone physical verification are pending. This readiness feature must not be described as tested until that verification is complete.
