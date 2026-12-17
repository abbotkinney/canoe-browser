import test from "node:test";
import assert from "node:assert/strict";
import { connectLWebTopology, validateLWebSnapshot } from "../adapters/lweb-topology.js";

class FakeSocket {
  static instances = [];
  constructor(url) { this.url = url; this.listeners = {}; this.readyState = 0; FakeSocket.instances.push(this); }
  addEventListener(name, fn) { (this.listeners[name] ||= []).push(fn); }
  emit(name, event = {}) { for (const fn of this.listeners[name] || []) fn(event); }
  close() { this.readyState = 3; this.emit("close"); }
}

test("LWeb snapshot contract requires schema version and all three arrays", () => {
  assert.equal(validateLWebSnapshot({ schema_version: 1, nodes: [], links: [], observations: [] }), true);
  assert.equal(validateLWebSnapshot({ schema_version: 2, nodes: [], links: [], observations: [] }), false);
  assert.equal(validateLWebSnapshot({ schema_version: 1, nodes: [], links: [] }), false);
});

test("client forwards host snapshots and reports connection state", () => {
  const snapshots = [], statuses = [];
  const client = connectLWebTopology({
    url: "ws://127.0.0.1:8766",
    WebSocketImpl: FakeSocket,
    onSnapshot: value => snapshots.push(value),
    onStatus: value => statuses.push(value)
  });
  const socket = FakeSocket.instances.at(-1);
  assert.equal(socket.url, "ws://127.0.0.1:8766");
  socket.emit("open");
  const snapshot = { schema_version: 1, revision: 4, nodes: [{ id: "rp13:7" }], links: [], observations: [] };
  socket.emit("message", { data: JSON.stringify(snapshot) });
  assert.deepEqual(snapshots[0], snapshot);
  assert.equal(statuses.at(-1).nodeCount, 1);
  client.close();
  assert.equal(client.readyState, 3);
});

test("client rejects invalid endpoint schemes", () => {
  assert.throws(() => connectLWebTopology({ url: "https://example.test", WebSocketImpl: FakeSocket }), /ws:\/\/ or wss:\/\//);
});
