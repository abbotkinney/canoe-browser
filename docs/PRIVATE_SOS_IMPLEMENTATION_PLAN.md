# Private SOS — Minimal Implementation Plan

**Status:** Proposed foundation. No SOS behavior is implemented by this document.

## Product rule

Private SOS is a private safety line between people who explicitly invite and accept one another. It is not chat, a public social network, background tracking, or a replacement for 911.

The app must never claim an alert was delivered, acknowledged, or escalated unless that event was actually observed and recorded.

## Repository decision

Build the first Android implementation inside the existing Canoe Browser Android application:

- App: `android/udp-demo`
- Native package: `org.canoe.udp`
- Existing browser, local identity, foreground service, and LAN discovery remain separate existing features.
- Do not add OpenSOS, QuicLoc, SafeHer, or other applications as runtime dependencies. Their useful patterns can inform design only.

The separate `abbotkinney/lweb` repository is currently a WebGPU runtime shell, not the Android phone application. Hark-LWeb is a workbench/patch repository. Canoe Browser is currently the closest existing Android app foundation.

## Critical transport boundary

The existing Canoe UDP/VCF demo is plaintext and unauthenticated. Its stable node ID is a local identifier, not a cryptographic identity. Peer sightings are unauthenticated. Its existing page-transfer digest detects accidental corruption, not sender authenticity.

**Therefore: Private SOS must not send sensitive SOS content, precise location, or trusted-contact data over the existing UDP/VCF path.** Do not reuse that path as if it were secure.

The first secure direct-phone transport must be separately implemented and verified. Android BLE/GATT is the first candidate. A transport is not considered ready until two physical devices exchange an authenticated, integrity-protected message and the recipient app verifies it. If there is no working route, the alert remains queued and visibly undelivered.

## Small architecture

Keep one feature module with five responsibilities:

1. **Contacts** — explicit invitation, acceptance, identity binding, revocation, and per-contact permissions.
2. **Incident** — create, cancel, resolve, expiry, and incident correlation.
3. **Location** — request device location on demand; preserve source, capture time, and accuracy. Distinguish current, last-known, stale, and unavailable.
4. **Message security** — authenticated sender, recipient-bound encryption, integrity, replay protection, and signed receipts. The concrete credential and cryptographic profile must be selected and reviewed before implementation; do not invent a wire format.
5. **Transport adapter** — first secure direct BLE/GATT path. Additional routes are added only when they are real, authorized, and independently verified.

The SOS service owns the incident lifecycle and does not depend on a particular transport.

## First version: only the essentials

- Pair/enroll two real devices with explicit user approval.
- Invite one trusted contact and require acceptance.
- Grant that contact only the permissions the user selected.
- Start an SOS from the sender's device.
- Capture actual location if permission and a fix are available; otherwise report unavailable.
- Send an authenticated, recipient-bound SOS over the verified direct transport.
- Show separate states: Created, Queued, Relayed, Delivered, Acknowledged, Escalated, Resolved, Expired.
- Let the recipient actively acknowledge.
- Let the sender cancel or resolve the incident.

No general chat, public discovery, hidden tracking, automatic contact-book authorization, or automatic public-emergency-service notification.

## Receipt meanings

- **Queued:** stored locally; no recipient delivery claim.
- **Relayed:** an authorized relay accepted custody; not proof the recipient received it.
- **Delivered:** the recipient application verified and accepted the message.
- **Acknowledged:** a human recipient actively responded.
- **Resolved:** the incident was explicitly closed under the incident policy.

Every receipt must identify what event it attests to and its evidence/signing authority. A transport ACK is not a human acknowledgment.

## Safety check (phase two)

After direct SOS works, add an optional arrival/safety deadline:

1. The user sets a deadline and chooses an authorized contact.
2. The app reminds the user before the deadline.
3. If no confirmation arrives, it notifies the designated contact.
4. Escalation occurs only according to actions the user configured in advance.

A missed deadline is not proof of an emergency.

## Implementation sequence

1. **Audit and preserve** the existing app boundaries. Do not change VCF/RP13 wire formats.
2. **Specify identity and contact enrollment** against the existing L-Web identity/capability proposals. Discovery and a local node ID are not authentication.
3. **Implement the incident and location domain model** without presenting an unverified transport as working.
4. **Implement authenticated direct BLE/GATT** with replay protection and recipient authorization.
5. **Integrate a minimal native SOS screen** only after the secure message path exists.
6. **Build and install on two physical Android phones**; verify actual exchange, actual location provenance, receipt meanings, disconnect behavior, and cancellation.
7. Add iPhone support through a native iOS transport adapter using the same application-level contracts and supported Apple background behavior.

## Verification gates

Software tests may verify parsing, state transitions, authorization decisions, and cryptographic vectors. They do not prove radio range or physical delivery.

The first field-verification record must include the actual phone models/OS versions, transport used, connection conditions, measured delivery outcome, location timestamp/accuracy, and recipient acknowledgment. Do not use synthetic data or loopback as a substitute.

## Explicit non-claims

Until verified, this project does not claim:

- encrypted or authenticated SOS delivery;
- BLE mesh or multi-hop relay;
- delivery without any available communications path;
- continuous background reachability on Android or iOS;
- one-mile BLE range;
- guaranteed GPS availability or accuracy;
- automatic 911/public emergency-service notification.

Private SOS must clearly tell the user when a message has not been delivered.
