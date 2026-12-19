/* Browser-facing RPJ transport adapter for Canoe's existing AdapterHub.
 * The RP-13 frame stays opaque. Credentials and signing stay host-injected.
 */
const asBytes = value => value instanceof Uint8Array ? value : new Uint8Array(value);
const toBase64 = bytes => {
  let binary = "";
  for (let i = 0; i < bytes.length; i += 0x8000) {
    binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  }
  return btoa(binary);
};
const fromHex = value => {
  if (typeof value !== "string" || !/^(?:[0-9a-f]{26}|[0-9a-f]{38})$/i.test(value)) {
    throw new Error("invalid RPJ frame hex");
  }
  return Uint8Array.from(value.match(/../g), pair => parseInt(pair, 16));
};

export class RPJWebSocketAdapter {
  constructor({
    url, tokenProvider, signEnvelope, WebSocketImpl = globalThis.WebSocket,
    onStatus = () => {}, adapterId = "rpj-wss", maxFrameBytes = 19,
    connectTimeoutMs = 10000
  } = {}) {
    if (typeof url !== "string" || !/^wss:\/\//i.test(url) &&
        !/^ws:\/\/(localhost|127\.0\.0\.1)(:\d+)?\//i.test(url)) {
      throw new TypeError("RPJ stream requires wss:// (or localhost ws://)");
    }
    if (typeof tokenProvider !== "function") throw new TypeError("tokenProvider is required");
    if (typeof WebSocketImpl !== "function") throw new TypeError("WebSocket is unavailable");
    if (!Number.isInteger(maxFrameBytes) || maxFrameBytes < 19) throw new TypeError("invalid frame MTU");
    this.url = url;
    this.tokenProvider = tokenProvider;
    this.signEnvelope = signEnvelope;
    this.WebSocketImpl = WebSocketImpl;
    this.onStatus = onStatus;
    this.adapter_id = adapterId;
    this.max_frame_bytes = maxFrameBytes;
    this.connectTimeoutMs = connectTimeoutMs;
    this.socket = null;
    this.closed = true;
    this.queue = [];
    this.waiters = [];
    this.openPromise = null;
    this.signalHandlers = new Set();
  }

  subscribeSignals(handler) {
    if (typeof handler !== "function") throw new TypeError("signal handler is required");
    this.signalHandlers.add(handler);
    return () => this.signalHandlers.delete(handler);
  }

  async sendSignal(message) {
    const socket = await this.open();
    if (socket.readyState !== 1) throw new Error("RPJ rendezvous socket is not open");
    if (!message || !["announce", "offer", "answer", "ice", "close"].includes(message.op)) throw new Error("invalid rendezvous message");
    socket.send(JSON.stringify(message));
  }

  status(state, detail = {}) {
    try { this.onStatus(Object.freeze({ adapter_id: this.adapter_id, state, ...detail })); } catch {}
  }

  async open() {
    if (this.socket?.readyState === 1) return this.socket;
    if (this.openPromise) return this.openPromise;
    this.closed = false;
    this.openPromise = (async () => {
      const token = await this.tokenProvider();
      if (typeof token !== "string" || token.length < 16 || token.length > 4096) {
        throw new Error("short-lived RPJ read token unavailable");
      }
      const socket = new this.WebSocketImpl(this.url);
      this.socket = socket;
      await new Promise((resolve, reject) => {
        let settled = false;
        const timeout = setTimeout(() => finish(new Error("RPJ WebSocket connection timed out")), this.connectTimeoutMs);
        const finish = error => {
          if (settled) return;
          settled = true; clearTimeout(timeout);
          if (error) reject(error); else resolve();
        };
        socket.addEventListener("open", () => {
          socket.send(JSON.stringify({ op: "subscribe", token }));
          this.status("subscribing");
          finish();
        }, { once: true });
        socket.addEventListener("error", () => finish(new Error("RPJ WebSocket connection failed")), { once: true });
        socket.addEventListener("close", event => {
          this.status("closed", { code: event.code });
          if (this.socket === socket) {
            this.socket = null;
            this.openPromise = null;
          }
          this.failWaiters(new Error("RPJ WebSocket closed"));
        });
        socket.addEventListener("message", event => this.handleMessage(event.data));
      });
      this.status("connected");
      return socket;
    })().catch(error => {
      this.status("error", { message: String(error?.message || error) });
      this.openPromise = null;
      throw error;
    });
    return this.openPromise;
  }

  handleMessage(raw) {
    let event;
    try {
      if (typeof raw !== "string" || raw.length > 256 * 1024) throw new Error("oversize stream event");
      event = JSON.parse(raw);
    } catch (error) {
      this.status("error", { message: String(error?.message || error) });
      return;
    }
    if (event.type === "rpj.peer" || event.type === "rpj.signal") {
      for (const handler of this.signalHandlers) {
        try { handler(event); } catch (error) { this.status("signal-error", { message: String(error?.message || error) }); }
      }
      return;
    }
    if (event.type === "rpj.subscribed") {
      this.status("subscribed", { clients: event.clients, anchor_crc32: event.anchor_crc32 });
      return;
    }
    if (event.type === "rpj.error") {
      this.status("rejected", { message: event.error || "RPJ stream rejected message" });
      return;
    }
    if (event.type !== "rpj.frames" || !Array.isArray(event.frames)) return;
    for (const encoded of event.frames) {
      try {
        const frame = fromHex(encoded);
        this.push(Object.freeze({
          frame, received_at: Math.floor(Date.now() / 1000),
          envelope_id: event.id, status: event.status, result: event.results || []
        }));
      } catch (error) {
        this.status("error", { message: String(error?.message || error) });
      }
    }
  }

  push(item) {
    const waiter = this.waiters.shift();
    if (waiter) waiter.resolve({ value: item, done: false });
    else {
      if (this.queue.length >= 256) this.queue.shift();
      this.queue.push(item);
    }
  }

  failWaiters(error) {
    for (const waiter of this.waiters.splice(0)) waiter.reject(error);
  }

  async *receive() {
    this.closed = false;
    let retryMs = 500;
    while (!this.closed) {
      try {
        const socket = await this.open();
        retryMs = 500;
        while (!this.closed && socket.readyState === 1) {
          if (this.queue.length) {
            yield this.queue.shift();
            continue;
          }
          const item = await new Promise((resolve, reject) => {
            this.waiters.push({ resolve, reject });
          });
          if (item.done) return;
          yield item.value;
        }
      } catch (error) {
        if (this.closed) return;
        this.status("reconnecting", { message: String(error?.message || error) });
      }
      if (!this.closed) {
        await new Promise(resolve => setTimeout(resolve, retryMs));
        retryMs = Math.min(10000, retryMs * 2);
      }
    }
  }

  async send(frame, peerGatewayId = null) {
    const bytes = asBytes(frame);
    if (bytes.length !== 13 && bytes.length !== 19) throw new Error("RP-13 frame must be 13 or 19 bytes");
    if (!this.signEnvelope) throw new Error("outbound RPJ signing is not provisioned on this browser host");
    const socket = await this.open();
    if (socket.readyState !== 1) throw new Error("RPJ WebSocket is not open");
    const envelope = await this.signEnvelope(bytes, peerGatewayId);
    if (!envelope || envelope.rpj !== 1 || !Array.isArray(envelope.f) ||
        envelope.f.length !== 1 || envelope.f[0] !== toBase64(bytes)) {
      throw new Error("host signer returned an invalid or frame-mismatched RPJ envelope");
    }
    socket.send(JSON.stringify(envelope));
    return { adapter_overhead_bytes: new TextEncoder().encode(JSON.stringify(envelope)).length - bytes.length };
  }

  async close() {
    this.closed = true;
    const socket = this.socket;
    this.socket = null;
    this.openPromise = null;
    if (socket && socket.readyState < 2) socket.close(1000, "Canoe node stopped");
    this.failWaiters(new Error("RPJ adapter closed"));
    this.queue.length = 0;
    this.signalHandlers.clear();
    this.status("stopped");
  }
}

/* Joins the RPJ adapter to Canoe's existing identity/runtime and AdapterHub.
 * It deliberately does not invent peer identities from a stream subscription.
 */
export class CanoeMeshLifecycle {
  constructor({ nodeRuntime, adapterHub, adapter, onFrame = () => {}, onStatus = () => {}, anchorIds = [] } = {}) {
    if (!nodeRuntime || typeof nodeRuntime.initialize !== "function") throw new TypeError("initialized LWebNodeRuntime provider is required");
    if (!adapterHub || typeof adapterHub.addAdapter !== "function" || typeof adapterHub.start !== "function") throw new TypeError("AdapterHub is required");
    if (!adapter || typeof adapter.receive !== "function") throw new TypeError("RPJ receive adapter is required");
    this.nodeRuntime = nodeRuntime;
    this.adapterHub = adapterHub;
    this.adapter = adapter;
    this.onFrame = onFrame;
    this.onStatus = onStatus;
    this.anchorIds = anchorIds;
    this.started = false;
  }

  async start(now) {
    if (this.started) throw new Error("Canoe mesh lifecycle already started");
    let identity;
    try { identity = this.nodeRuntime.getIdentity(); }
    catch { identity = await this.nodeRuntime.initialize(now); }
    this.adapterHub.addAdapter(this.adapter);
    this.started = true;
    this.onStatus({ state: "identity-ready", gateway_id: identity.gateway_id, key_epoch: identity.key_epoch });
    await this.adapterHub.start({
      anchorIds: this.anchorIds,
      onFrame: async item => this.onFrame(item),
      onPeer: async peer => this.onStatus({ state: "peer-announcement", peer })
    });
    this.onStatus({ state: "running", gateway_id: identity.gateway_id, transport: this.adapter.adapter_id });
    return identity;
  }

  async stop() {
    if (!this.started) return;
    this.started = false;
    await this.adapterHub.close();
    this.onStatus({ state: "stopped" });
  }
}
