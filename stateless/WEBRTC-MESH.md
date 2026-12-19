# Canoe browser-to-browser WebRTC mesh

## Runtime path

1. Canoe initializes its host-provisioned Ed25519 identity and pinned fingerprint.
2. The browser redeems a one-use join code through the RP13 host session issuer.
3. The RPJ WebSocket adapter subscribes with the short-lived scoped token.
4. Each node announces a signed, expiring Ed25519 peer descriptor.
5. The rendezvous gateway forwards signed offers, answers and ICE candidates to the addressed gateway ID.
6. Peers verify the pinned identity and the signature over each signaling message before accepting SDP or ICE.
7. ICE checks direct candidates first and uses TURN relaying when direct connectivity fails.
8. An ordered DataChannel carries unchanged 13-byte RP-13 or 19-byte RP13E frames to the Canoe frame callback.

## ICE requirements

Provision both STUN and TURN in `rtcConfiguration.iceServers`. TURN credentials should be short-lived and injected by the trusted host bootstrap. The implementation rejects a configuration that omits either class of server. Production deployments should support UDP and TURN/TLS over TCP for restrictive networks. WebRTC's ICE and TURN requirements are described in [RFC 8835](https://www.rfc-editor.org/rfc/rfc8835.html) and [RFC 8656](https://www.rfc-editor.org/rfc/rfc8656.html).

## Trust model

- A WebSocket subscriber count is not a peer identity.
- A signed announcement is accepted only after the host's `verifyPinnedKey` callback confirms the key and fingerprint.
- Offers, answers, ICE candidates and close messages are signed by the sender's device identity.
- The signaling gateway binds the sender ID to the short-lived browser session and only routes to an online target session.
- A DataChannel does not imply mesh membership, relay authority, or permission to transmit on physical radio.
- The current deterministic offer rule lets the lower gateway ID initiate, avoiding simultaneous-offer glare.

## Integration point

`LWebRTCDataChannelMesh` implements Canoe's existing AdapterHub adapter contract (`adapter_id`, `max_frame_bytes`, `send`, `receive`, `close`). The field-console lifecycle adds it to the same AdapterHub as the RPJ WebSocket adapter, so received frames pass through the same deduplication, bounded queue, accounting and host frame-admission callback. It does not create a second state engine or alter RP-13.

## Not claimed

Automated browser-mock tests validate signature, signaling, ICE configuration and DataChannel frame preservation. They do not prove two real browsers can connect through a deployed TURN service, nor do they prove physical LoRa, BLE, Reticulum or LXMF interoperability. Those require a live two-host test and radio hardware.


## Sentinel and Crawlway hooks

The adapter requires host-provided `sentinelAuthorize` and `crawlwayObserve` callbacks. Sentinel authorization is default-deny and is checked before initiating or accepting a peer connection. Crawlway receives verified peer encounter evidence but cannot grant membership. These are integration hooks, not an implementation of the not-yet-ratified upgraded Sentinel/Crawlway/MNP specification. The MNP group-hydration adapter remains disabled until its identity, hydration, cache-admission and splice contracts are authoritative.


## Host bootstrap composition

The static field console reads `window.__LWEB_MESH_BOOTSTRAP__`. A trusted host bootstrap script can create it from an already provisioned, pinned browser identity:

```js
import { createCanoeMeshBootstrap } from "./browser-host.js";

window.__LWEB_MESH_BOOTSTRAP__ = await createCanoeMeshBootstrap({
  pinnedFingerprint: operatorPinnedFingerprint,
  activeTableHash,
  activeDictCrc32,
  registry,
  anchorIds,
  capabilities: ["telemetry.read"],
  apiBase: "https://mesh.example",
  streamUrl: "wss://mesh.example/v1/stream",
  joinCode: oneUseOperatorJoinCode,
  verifyPinnedKey,
  sentinelAuthorize,
  crawlwayObserve,
  rtcConfiguration: {
    iceServers: [
      { urls: "stun:stun.example:3478" },
      { urls: "turns:turn.example:5349", username: shortLivedTurnUser, credential: shortLivedTurnCredential }
    ]
  }
});
```

The browser identity must already be provisioned in IndexedDB and pinned out of band. The join code is one-use and should be injected per tester/session, not committed into the static page. The factory does not create or silently replace an identity.
