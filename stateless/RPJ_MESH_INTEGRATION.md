# Canoe browser node: RPJ stream lifecycle

**Status:** browser transport adapter and lifecycle integration added. A production browser identity/session broker is still required; the static field page does not embed long-lived secrets.

## Integration path

rpj-websocket-adapter.js implements Canoe's existing AdapterHub transport contract:

1. A trusted host bootstrap supplies the already provisioned LWebNodeRuntime and existing AdapterHub.
2. The adapter asks the host for a short-lived RPJ stream read token through tokenProvider().
3. It opens the configured wss://…/v1/stream endpoint and sends the existing subscribe handshake.
4. Each rpj.frames event is decoded from hex into the original 13- or 19-byte frame and yielded to AdapterHub.
5. AdapterHub.accept() performs the existing cross-adapter deduplication, queueing and accounting. Canoe's normal frame callback receives the resulting queue item.
6. On page shutdown, the lifecycle closes the WebSocket adapter and the hub.

The field console exposes **Connect browser stream**. It only starts when a host bootstrap is present; otherwise it reports that identity and short-lived session provisioning are missing.

## Host bootstrap contract

Before the user presses Connect, a trusted Canoe host integration may provide:

    window.__LWEB_MESH_BOOTSTRAP__ = {
      nodeRuntime,       // host-provisioned device identity
      adapterHub,        // existing Canoe AdapterHub, including other transports
      streamUrl: "wss://mesh.example/v1/stream",
      tokenProvider: async () => obtainShortLivedScopedReadToken(),
      signEnvelope: async (frame, peerGatewayId) =>
        hostSignRPJEnvelope(frame, peerGatewayId), // optional; outbound disabled without it
      anchorIds: [/* canonical anchor IDs */],
      onFrame: item => { /* optional application callback */ }
    };

The host must implement token issuance and signing using its protected key store or authenticated backend. Do not put a shared HMAC key or reusable read token in this static JavaScript bundle, URL query string, or local storage. signEnvelope is optional; without it the browser adapter is receive-only.

## Important layer boundaries

- A stream subscription is not peer discovery. The current RPJ WebSocket gateway does not emit signed peer announcements, so this adapter does not invent peer identities or call onPeer from a socket count.
- A frame received from the stream is not automatically authorized for every application. Existing RPJ validation and StateEngine admission happen at the gateway; Canoe still needs its local identity/capability and application policy.
- This WebSocket is an IP carrier. It is not BLE, LoRa, RF mesh, or browser-to-browser WebRTC.
- The node runtime's gateway ID is not automatically an RP-13 sender ID or a Reticulum/LXMF identity hash.
- Other physical and network adapters remain independent members of the same AdapterHub. Their frames are deduplicated by the existing hub.

## Local verification

From stateless/:

    npm run check:lweb-node
    npm run test:lweb-node

The test suite uses a mocked WebSocket. A real multi-browser test still needs a deployed WSS endpoint, a short-lived token issuer, a provisioned host identity and a configured RPJ signing service.
