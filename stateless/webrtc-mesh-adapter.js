/* Browser-to-browser LWeb carrier.
 * Signaling is host-injected and must be authenticated; this module never treats
 * a WebRTC connection as mesh membership or authority.
 */
const enc = new TextEncoder();
const asBytes = value => value instanceof Uint8Array ? value : new Uint8Array(value);
const hex = bytes => Array.from(bytes, b => b.toString(16).padStart(2, "0")).join("");
const validFrame = frame => {
  const b = asBytes(frame);
  return (b.length === 13 || b.length === 19) && (b[0] >>> 6) === 1;
};
const stable = value => {
  if (Array.isArray(value)) return value.map(stable);
  if (value && typeof value === "object") return Object.fromEntries(Object.keys(value).sort().map(key => [key, stable(value[key])]));
  return value;
};
const canonical = value => JSON.stringify(stable(value));
const announcementBytes = value => enc.encode("lweb.peer-announcement/1\0" + canonical(value));
const signalBytes = value => enc.encode("lweb.webrtc-signal/1\0" + canonical(value));

export async function createSignedPeerAnnouncement({ nodeRuntime, now = () => Math.floor(Date.now()/1000), ttlSeconds = 90, carriers = ["webrtc"] } = {}) {
  if (!nodeRuntime?.getIdentity || !nodeRuntime?.identityProvider?.sign) throw new TypeError("initialized Canoe node runtime is required");
  const identity = nodeRuntime.getIdentity();
  const issued = now();
  if (!Number.isSafeInteger(issued) || !Number.isInteger(ttlSeconds) || ttlSeconds < 10 || ttlSeconds > 300) throw new TypeError("invalid announcement lifetime");
  const unsigned = {
    v: 1, gateway_id: identity.gateway_id, key_epoch: identity.key_epoch,
    fingerprint: identity.fingerprint, pubkey_ed25519: hex(identity.pubkey_ed25519),
    table_hash: identity.cartridges[0][0], issued_at: issued, expires_at: issued + ttlSeconds,
    can_relay: identity.can_relay === true,
    capabilities: nodeRuntime.capabilities?.list?.() || [],
    carriers: [...new Set(carriers)].sort()
  };
  const signature = await nodeRuntime.identityProvider.sign("lweb.peer-announcement/1", enc.encode(canonical(unsigned)));
  return Object.freeze({ ...unsigned, signature: hex(signature) });
}

export async function verifyPeerAnnouncement(announcement, { verifyPinnedKey, now = () => Math.floor(Date.now()/1000) } = {}) {
  if (!announcement || announcement.v !== 1 || !Number.isSafeInteger(announcement.gateway_id) || announcement.gateway_id < 1 ||
      !Number.isSafeInteger(announcement.key_epoch) || announcement.key_epoch < 1 || !Number.isSafeInteger(announcement.issued_at) ||
      !Number.isSafeInteger(announcement.expires_at) || announcement.expires_at <= now() ||
      announcement.issued_at > now() + 30 || announcement.expires_at - announcement.issued_at > 300 ||
      !/^[0-9a-f]{64}$/.test(announcement.pubkey_ed25519 || "") ||
      !/^[0-9a-f]{64}$/.test(announcement.fingerprint || "") ||
      !/^[0-9a-f]{128}$/.test(announcement.signature || "") ||
      !Number.isSafeInteger(announcement.table_hash) || announcement.table_hash < 0 || announcement.table_hash > 0xffffffff ||
      !Array.isArray(announcement.carriers) || announcement.carriers.some(x => typeof x !== "string") ||
      !Array.isArray(announcement.capabilities) || announcement.capabilities.some(x => typeof x !== "string") ||
      typeof announcement.can_relay !== "boolean" ||
      typeof verifyPinnedKey !== "function") throw new Error("invalid or expired peer announcement");
  const { signature, ...unsigned } = announcement;
  const trusted = await verifyPinnedKey(unsigned);
  if (!trusted) throw new Error("peer is not in the trusted identity registry");
  const rawKey = Uint8Array.from(unsigned.pubkey_ed25519.match(/../g), x => parseInt(x,16));
  const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", rawKey));
  if (hex(digest) !== unsigned.fingerprint) throw new Error("peer fingerprint mismatch");
  const key = await crypto.subtle.importKey("raw", rawKey, { name: "Ed25519" }, false, ["verify"]);
  const sig = Uint8Array.from(signature.match(/../g), x => parseInt(x,16));
  const ok = await crypto.subtle.verify({ name: "Ed25519" }, key, sig, announcementBytes(unsigned));
  if (!ok) throw new Error("peer announcement signature invalid");
  return Object.freeze({ ...unsigned });
}

export class LWebRTCDataChannelMesh {
  constructor({ nodeRuntime, sendSignal, subscribeSignals, verifyPinnedKey, sentinelAuthorize, crawlwayObserve, rtcConfiguration,
    onFrame = () => {}, onPeer = () => {}, RTCPeerConnectionImpl = globalThis.RTCPeerConnection,
    maxMessageBytes = 64 * 1024 } = {}) {
    if (!nodeRuntime?.getIdentity || !nodeRuntime?.identityProvider?.sign) throw new TypeError("nodeRuntime is required");
    if (typeof sendSignal !== "function" || typeof subscribeSignals !== "function") throw new TypeError("authenticated signaling callbacks are required");
    if (typeof verifyPinnedKey !== "function") throw new TypeError("pinned peer verifier is required");
    if (typeof sentinelAuthorize !== "function") throw new TypeError("sentinel authorization policy is required");
    if (typeof crawlwayObserve !== "function") throw new TypeError("crawlway observation hook is required");
    if (typeof RTCPeerConnectionImpl !== "function") throw new TypeError("WebRTC is unavailable");
    if (!rtcConfiguration || !Array.isArray(rtcConfiguration.iceServers) ||
        !rtcConfiguration.iceServers.some(s => (Array.isArray(s.urls) ? s.urls : [s.urls]).some(u => /^stun:/i.test(u || ""))) ||
        !rtcConfiguration.iceServers.some(s => (Array.isArray(s.urls) ? s.urls : [s.urls]).some(u => /^turns?:/i.test(u || "")))) {
      throw new TypeError("both STUN and TURN ICE servers are required");
    }
    this.nodeRuntime = nodeRuntime; this.sendSignal = sendSignal; this.subscribeSignals = subscribeSignals;
    this.verifyPinnedKey = verifyPinnedKey; this.sentinelAuthorize = sentinelAuthorize;
    this.crawlwayObserve = crawlwayObserve; this.rtcConfiguration = rtcConfiguration;
    this.onFrame = onFrame; this.onPeer = onPeer; this.RTCPeerConnectionImpl = RTCPeerConnectionImpl;
    this.maxMessageBytes = maxMessageBytes; this.peers = new Map(); this.started = false; this.unsubscribe = null;
    this.adapter_id = "webrtc-datachannel"; this.max_frame_bytes = 19;
    this.frameQueue = []; this.frameWaiters = []; this.closed = false; this.pendingIce = new Map();
  }

  async start() {
    if (this.started) return;
    this.closed = false;
    this.started = true;
    this.unsubscribe = await this.subscribeSignals(message => {
      this.handleSignal(message).catch(error => this.onPeer({ state:"signal-rejected", message:String(error?.message || error) }));
    });
    const announcement = await createSignedPeerAnnouncement({ nodeRuntime: this.nodeRuntime });
    await this.sendSignal({ op: "announce", announcement });
    this.onPeer({ state: "announced", gateway_id: announcement.gateway_id });
  }

  async emitSignal(message) {
    const announcement = await createSignedPeerAnnouncement({ nodeRuntime: this.nodeRuntime });
    const unsigned = { ...message, announcement };
    const signature = await this.nodeRuntime.identityProvider.sign("lweb.webrtc-signal/1", enc.encode(canonical(unsigned)));
    await this.sendSignal({ ...unsigned, signature: hex(signature) });
  }

  async verifySignedSignal(message) {
    if (!message.announcement || typeof message.signature !== "string" || !/^[0-9a-f]{128}$/.test(message.signature)) {
      throw new Error("unsigned WebRTC signaling message");
    }
    const peer = await verifyPeerAnnouncement(message.announcement, { verifyPinnedKey: this.verifyPinnedKey });
    if (peer.gateway_id !== message.from) throw new Error("signaling sender does not match signed peer identity");
    const { signature, type: _relayType, ...unsigned } = message;
    const rawKey = Uint8Array.from(peer.pubkey_ed25519.match(/../g), x => parseInt(x,16));
    const key = await crypto.subtle.importKey("raw", rawKey, { name:"Ed25519" }, false, ["verify"]);
    const sig = Uint8Array.from(signature.match(/../g), x => parseInt(x,16));
    if (!await crypto.subtle.verify({ name:"Ed25519" }, key, sig, signalBytes(unsigned))) throw new Error("WebRTC signaling signature invalid");
    return peer;
  }

  async flushPendingIce(peerId, pc) {
    const pending = this.pendingIce.get(peerId) || [];
    this.pendingIce.delete(peerId);
    for (const candidate of pending) await pc.addIceCandidate(candidate);
  }

  async connect(announcement) {
    const peer = await verifyPeerAnnouncement(announcement, { verifyPinnedKey: this.verifyPinnedKey });
    await this.crawlwayObserve(peer, { carrier:"webrtc-signaling", observed_at:Math.floor(Date.now()/1000) });
    if (await this.sentinelAuthorize(peer, { action:"connect", carrier:"webrtc" }) !== true) throw new Error("sentinel policy denied peer connection");
    const localId = this.nodeRuntime.getIdentity().gateway_id;
    if (peer.gateway_id === localId) throw new Error("cannot connect a node to itself");
    if (localId > peer.gateway_id) throw new Error("only the lower gateway ID initiates the WebRTC offer");
    if (this.peers.has(peer.gateway_id)) return this.peers.get(peer.gateway_id);
    const pc = new this.RTCPeerConnectionImpl(this.rtcConfiguration);
    const state = { peer, pc, channel: null, makingOffer: true, polite: localId > peer.gateway_id };
    this.peers.set(peer.gateway_id, state);
    pc.onicecandidate = event => {
      if (event.candidate) this.emitSignal({ op: "ice", to: peer.gateway_id, from: localId, candidate: event.candidate.toJSON ? event.candidate.toJSON() : { candidate:event.candidate.candidate, sdpMid:event.candidate.sdpMid, sdpMLineIndex:event.candidate.sdpMLineIndex, usernameFragment:event.candidate.usernameFragment } }).catch(error => this.onPeer({state:"signal-error",gateway_id:peer.gateway_id,message:String(error.message||error)}));
    };
    pc.ondatachannel = event => this.attachChannel(state, event.channel);
    pc.onconnectionstatechange = () => this.onPeer({ state: pc.connectionState, gateway_id: peer.gateway_id });
    const channel = pc.createDataChannel("lweb-rp13", { ordered: true });
    this.attachChannel(state, channel);
    try {
      const offer = await pc.createOffer();
      await pc.setLocalDescription(offer);
      await this.emitSignal({ op: "offer", to: peer.gateway_id, from: localId, description: { type:pc.localDescription.type, sdp:pc.localDescription.sdp } });
      state.makingOffer = false;
    } catch (error) {
      this.peers.delete(peer.gateway_id); pc.close(); throw error;
    }
    return state;
  }

  async *receive() {
    while (!this.closed) {
      if (this.frameQueue.length) { yield this.frameQueue.shift(); continue; }
      const item = await new Promise(resolve => this.frameWaiters.push(resolve));
      if (item.done) return;
      yield item.value;
    }
  }

  enqueueFrame(item) {
    const waiter = this.frameWaiters.shift();
    if (waiter) waiter({ value:item, done:false });
    else {
      if (this.frameQueue.length >= 256) this.frameQueue.shift();
      this.frameQueue.push(item);
    }
  }

  attachChannel(state, channel) {
    state.channel = channel;
    channel.binaryType = "arraybuffer";
    channel.onmessage = event => {
      const data = event.data;
      if (!(data instanceof ArrayBuffer) || data.byteLength > this.maxMessageBytes) return;
      const frame = new Uint8Array(data);
      if (!validFrame(frame)) return;
      this.enqueueFrame({ frame, peer_gateway_id: state.peer.gateway_id, received_at: Math.floor(Date.now()/1000) });
    };
    channel.onopen = () => this.onPeer({ state: "datachannel-open", gateway_id: state.peer.gateway_id });
    channel.onclose = () => this.onPeer({ state: "datachannel-closed", gateway_id: state.peer.gateway_id });
  }

  async handleSignal(message) {
    const localId = this.nodeRuntime.getIdentity().gateway_id;
    if (!message || !Number.isSafeInteger(message.from) || message.from === localId) return;
    if (message.to !== undefined && message.to !== localId) return;
    if (message.op === "announce") {
      const peer = await verifyPeerAnnouncement(message.announcement, { verifyPinnedKey: this.verifyPinnedKey });
      await this.crawlwayObserve(peer, { carrier:"webrtc-signaling", observed_at:Math.floor(Date.now()/1000) });
      const allowed = await this.sentinelAuthorize(peer, { action:"discover", carrier:"webrtc" });
      this.onPeer({ state: allowed ? "discovered" : "quarantined", gateway_id: peer.gateway_id, announcement: peer });
      return;
      return;
    }
    const verifiedPeer = await this.verifySignedSignal(message);
    await this.crawlwayObserve(verifiedPeer, { carrier:"webrtc-signaling", observed_at:Math.floor(Date.now()/1000) });
    if (await this.sentinelAuthorize(verifiedPeer, { action:"connect", carrier:"webrtc" }) !== true) throw new Error("sentinel policy denied signaling peer");
    const state = this.peers.get(message.from);
    if (message.op === "offer" && !state) {
      const peer = verifiedPeer;
      const pc = new this.RTCPeerConnectionImpl(this.rtcConfiguration);
      const created = { peer, pc, channel: null, makingOffer: false, polite: this.nodeRuntime.getIdentity().gateway_id > peer.gateway_id };
      this.peers.set(peer.gateway_id, created);
      pc.onicecandidate = event => { if (event.candidate) this.emitSignal({ op:"ice", to:peer.gateway_id, from:this.nodeRuntime.getIdentity().gateway_id, candidate:event.candidate.toJSON ? event.candidate.toJSON() : { candidate:event.candidate.candidate, sdpMid:event.candidate.sdpMid, sdpMLineIndex:event.candidate.sdpMLineIndex, usernameFragment:event.candidate.usernameFragment } }).catch(()=>{}); };
      pc.ondatachannel = event => this.attachChannel(created, event.channel);
      pc.onconnectionstatechange = () => this.onPeer({ state:pc.connectionState, gateway_id:peer.gateway_id });
      await pc.setRemoteDescription(message.description);
      await this.flushPendingIce(peer.gateway_id, pc);
      const answer = await pc.createAnswer(); await pc.setLocalDescription(answer);
      await this.emitSignal({ op:"answer", to:peer.gateway_id, from:this.nodeRuntime.getIdentity().gateway_id, description:{ type:pc.localDescription.type, sdp:pc.localDescription.sdp } });
      return;
    }
    if (message.op === "ice" && message.candidate && (!state || !state.pc.remoteDescription)) {
      const pending = this.pendingIce.get(message.from) || [];
      if (pending.length < 64) pending.push(message.candidate);
      this.pendingIce.set(message.from, pending);
      return;
    }
    if (!state || state.peer.gateway_id !== verifiedPeer.gateway_id) return;
    if (message.op === "answer") {
      await state.pc.setRemoteDescription(message.description);
      await this.flushPendingIce(message.from, state.pc);
    } else if (message.op === "ice" && message.candidate) await state.pc.addIceCandidate(message.candidate);
    else if (message.op === "close") { state.pc.close(); this.peers.delete(message.from); this.pendingIce.delete(message.from); }
  }

  async send(frame, peerGatewayId = null) {
    const bytes = asBytes(frame);
    if (!validFrame(bytes)) throw new Error("only canonical 13-byte RP13 or 19-byte RP13E frames may be sent");
    const targets = peerGatewayId === null ? [...this.peers.values()] : [this.peers.get(peerGatewayId)].filter(Boolean);
    if (!targets.length) throw new Error("no authorized WebRTC peer is connected");
    for (const state of targets) {
      if (!state.channel || state.channel.readyState !== "open") continue;
      if (state.channel.bufferedAmount > this.maxMessageBytes * 4) throw new Error("DataChannel backpressure limit reached");
      state.channel.send(bytes);
    }
  }

  async stop() {
    this.started = false;
    try { await this.unsubscribe?.(); } catch {}
    this.unsubscribe = null;
    for (const [id, state] of this.peers) {
      try { await this.emitSignal({ op:"close", to:id, from:this.nodeRuntime.getIdentity().gateway_id }); } catch {}
      state.pc.close();
    }
    this.peers.clear();
    this.pendingIce.clear();
    this.closed = true;
    for (const waiter of this.frameWaiters.splice(0)) waiter({ value:undefined, done:true });
    this.frameQueue.length = 0;
    this.onPeer({ state:"stopped" });
  }

  async close() { return this.stop(); }
}
