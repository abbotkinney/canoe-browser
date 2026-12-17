/** Read-only client for the RP13 host's LWeb topology snapshot WebSocket.
 * Snapshot JSON is host-local interchange, never an RP13 wire frame.
 */
export function validateLWebSnapshot(value) {
  return !!value && typeof value === "object" && value.schema_version === 1 &&
    Array.isArray(value.nodes) && Array.isArray(value.links) &&
    Array.isArray(value.observations);
}

export function connectLWebTopology({ url, onSnapshot = () => {}, onStatus = () => {}, WebSocketImpl = WebSocket }) {
  if (typeof url !== "string" || !/^wss?:\/\//i.test(url)) {
    throw new TypeError("LWeb host URL must use ws:// or wss://");
  }
  const socket = new WebSocketImpl(url);
  onStatus({ state: "connecting", url });
  socket.addEventListener("open", () => onStatus({ state: "connected", url }));
  socket.addEventListener("message", event => {
    let snapshot;
    try { snapshot = JSON.parse(event.data); }
    catch { onStatus({ state: "error", message: "Host sent invalid JSON." }); return; }
    if (!validateLWebSnapshot(snapshot)) {
      onStatus({ state: "error", message: "Host snapshot schema is not supported." });
      return;
    }
    onSnapshot(snapshot);
    onStatus({
      state: "connected",
      revision: snapshot.revision ?? 0,
      nodeCount: snapshot.nodes.length,
      linkCount: snapshot.links.length
    });
  });
  socket.addEventListener("close", () => onStatus({ state: "disconnected", url }));
  socket.addEventListener("error", () => onStatus({ state: "error", message: "LWeb host connection failed." }));
  return Object.freeze({ close: () => socket.close(), get readyState() { return socket.readyState; } });
}
