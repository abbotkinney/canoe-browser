/* Canoe LWeb node runtime contracts.
 * Host identity, publication authority, and transport are injected capabilities.
 * This module never changes or interprets RP13/RP13E frame contents.
 */
import { resolveReference } from "./lweb-spec-v1.js";
import { sha256Bytes } from "./sha256.js";

export const CAPABILITIES = Object.freeze([
  "telemetry.read", "resource.publish", "bridge.forward",
  "radio.reconfigure", "keys.rotate", "sos.transmit"
]);
const PRIVILEGED = new Set(["bridge.forward","radio.reconfigure","keys.rotate","sos.transmit"]);
const DOMAIN = new TextEncoder().encode("lweb-resource-publication-v1\\0");
const encoder = new TextEncoder();
const hex = bytes => Array.from(bytes, b => b.toString(16).padStart(2,"0")).join("");
const isU32 = n => Number.isInteger(n) && n >= 0 && n <= 0xffffffff;
const isU64Safe = n => Number.isSafeInteger(n) && n >= 0;
const bytes = v => v instanceof Uint8Array ? v : new Uint8Array(v);

export class LWebNodeError extends Error {
  constructor(code) { super(code); this.name = "LWebNodeError"; this.code = code; }
}
const fail = code => { throw new LWebNodeError(code); };

export function publicationSigningBytes(pub) {
  const envelope = pub.envelope_19 == null ? null : hex(bytes(pub.envelope_19));
  const canonical = {
    uri: pub.uri, table_hash: pub.table_hash >>> 0,
    dict_crc32: pub.dict_crc32 >>> 0, gateway_id: pub.gateway_id >>> 0,
    key_epoch: pub.key_epoch >>> 0, seq: pub.seq,
    expires_at: pub.expires_at, source_kind: pub.source_kind,
    envelope_19_hex: envelope
  };
  const body = encoder.encode(JSON.stringify(canonical));
  const result = new Uint8Array(DOMAIN.length + body.length);
  result.set(DOMAIN); result.set(body, DOMAIN.length);
  return result;
}

export function validateDeviceDescriptor(descriptor, {
  pinnedFingerprint, activeTableHash, activeDictCrc32, anchorIds = []
} = {}) {
  if (!descriptor || typeof descriptor !== "object") fail("ERR_IDENTITY_DESCRIPTOR");
  if (!isU32(descriptor.gateway_id) || anchorIds.includes(descriptor.gateway_id)) fail("ERR_GATEWAY_ID");
  if (!(descriptor.pubkey_ed25519 instanceof Uint8Array) || descriptor.pubkey_ed25519.length !== 32) fail("ERR_PUBLIC_KEY");
  if (!Number.isInteger(descriptor.key_epoch) || descriptor.key_epoch < 1 || descriptor.key_epoch > 0xffffffff) fail("ERR_KEY_EPOCH");
  if (!Array.isArray(descriptor.cartridges) || !descriptor.cartridges.some(
    pair => Array.isArray(pair) && pair.length === 2 &&
      pair[0] === (activeTableHash >>> 0) && pair[1] === (activeDictCrc32 >>> 0)
  )) fail("ERR_CARTRIDGE_BINDING");
  if (typeof descriptor.can_relay !== "boolean") fail("ERR_RELAY_AUTHORITY");
  if (descriptor.expires_at !== undefined && (!isU64Safe(descriptor.expires_at) || descriptor.expires_at === 0)) fail("ERR_IDENTITY_EXPIRY");
  const fingerprint = hex(sha256Bytes(descriptor.pubkey_ed25519));
  if (typeof pinnedFingerprint !== "string" || fingerprint !== pinnedFingerprint.toLowerCase()) fail("ERR_IDENTITY_PIN_MISMATCH");
  return Object.freeze({
    gateway_id: descriptor.gateway_id,
    pubkey_ed25519: new Uint8Array(descriptor.pubkey_ed25519),
    key_epoch: descriptor.key_epoch,
    cartridges: Object.freeze(descriptor.cartridges.map(p => Object.freeze([p[0] >>> 0,p[1] >>> 0]))),
    can_relay: descriptor.can_relay,
    ...(descriptor.expires_at === undefined ? {} : {expires_at: descriptor.expires_at}),
    fingerprint
  });
}

export class DeviceIdentityProvider {
  constructor(hostProvider, options) {
    if (!hostProvider || typeof hostProvider.descriptor !== "function" || typeof hostProvider.sign !== "function") fail("ERR_IDENTITY_PROVIDER");
    this.host = hostProvider;
    this.options = options;
    this.identity = null;
  }
  async initialize(now = Math.floor(Date.now()/1000)) {
    // A locked/unreadable keystore or missing key must reject. This layer never creates keys.
    const descriptor = await this.host.descriptor();
    const checked = validateDeviceDescriptor(descriptor, this.options);
    if (checked.expires_at !== undefined && checked.expires_at <= now) fail("ERR_IDENTITY_EXPIRED");
    this.identity = checked;
    return checked;
  }
  getDescriptor() {
    if (!this.identity) fail("ERR_IDENTITY_NOT_INITIALIZED");
    return this.identity;
  }
  async sign(domain, payload) {
    const identity = this.getDescriptor();
    if (identity.expires_at !== undefined && identity.expires_at <= Math.floor(Date.now()/1000)) fail("ERR_IDENTITY_EXPIRED");
    const d = encoder.encode(String(domain));
    const p = bytes(payload);
    const input = new Uint8Array(d.length + 1 + p.length);
    input.set(d); input[d.length] = 0; input.set(p,d.length+1);
    const signature = await this.host.sign(input);
    const sig = bytes(signature);
    if (sig.length !== 64) fail("ERR_SIGNATURE_LENGTH");
    return new Uint8Array(sig);
  }
}

export class CapabilitySet {
  constructor(scopes = []) {
    const set = new Set(scopes);
    for (const scope of set) if (!CAPABILITIES.includes(scope)) fail("ERR_UNKNOWN_CAPABILITY");
    this.scopes = set;
    Object.freeze(this);
  }
  has(scope) { return this.scopes.has(scope); }
  require(scope) { if (!this.has(scope)) fail("ERR_CAPABILITY_DENIED"); }
  list() { return Object.freeze([...this.scopes].sort()); }
}

export class ResourcePublisher {
  constructor({ identityProvider, capabilities = [], registry, tableHash, dictCrc32,
    anchorIds = [], now = () => Math.floor(Date.now()/1000), maxClockSkew = 0 } = {}) {
    if (!identityProvider || !registry) fail("ERR_PUBLISHER_CONFIG");
    this.identityProvider = identityProvider;
    this.capabilities = capabilities instanceof CapabilitySet ? capabilities : new CapabilitySet(capabilities);
    this.registry = registry; this.tableHash = tableHash >>> 0; this.dictCrc32 = dictCrc32 >>> 0;
    this.anchorIds = anchorIds; this.now = now; this.maxClockSkew = maxClockSkew;
    this.highWater = new Map(); this.records = new Map();
  }
  async publish(input) {
    this.capabilities.require("resource.publish");
    const identity = this.identityProvider.getDescriptor();
    if (identity.expires_at !== undefined && identity.expires_at <= this.now()) fail("ERR_IDENTITY_EXPIRED");
    if (input.table_hash !== this.tableHash || input.dict_crc32 !== this.dictCrc32) fail("ERR_PUBLICATION_CARTRIDGE");
    if (input.gateway_id !== identity.gateway_id || input.key_epoch !== identity.key_epoch) fail("ERR_PUBLICATION_IDENTITY");
    if (!Number.isSafeInteger(input.seq) || input.seq < 1 || !isU64Safe(input.expires_at) || input.expires_at <= this.now()) fail("ERR_PUBLICATION_EXPIRY_OR_SEQUENCE");
    if (input.source_kind !== "measurement" && input.source_kind !== "analysis") fail("ERR_PUBLICATION_PROVENANCE");
    const resolved = resolveReference(input.uri, this.registry);
    if (resolved.table_hash !== this.tableHash.toString(16).padStart(8,"0")) fail("ERR_PUBLICATION_URI_TABLE");
    if (input.envelope_19 != null && bytes(input.envelope_19).length !== 19) fail("ERR_PUBLICATION_FRAME_LENGTH");
    const key = identity.gateway_id + ":" + identity.key_epoch;
    const previous = this.highWater.get(key) || 0;
    if (input.seq <= previous) fail("ERR_PUBLICATION_REPLAY");
    const pub = {
      uri: input.uri, table_hash: this.tableHash, dict_crc32: this.dictCrc32,
      gateway_id: identity.gateway_id, key_epoch: identity.key_epoch, seq: input.seq,
      expires_at: input.expires_at, source_kind: input.source_kind,
      envelope_19: input.envelope_19 == null ? null : new Uint8Array(bytes(input.envelope_19))
    };
    const signature = await this.identityProvider.sign("lweb-resource-publication-v1", publicationSigningBytes(pub));
    const record = Object.freeze({...pub, signature});
    // Commit replay high-water only after the host successfully signs.
    this.highWater.set(key, input.seq);
    this.records.set(input.uri, record);
    return record;
  }
  revoke(uri, reason) {
    this.capabilities.require("resource.publish");
    if (typeof uri !== "string" || typeof reason !== "string" || !reason.trim()) fail("ERR_REVOKE_ARGUMENT");
    this.records.delete(uri);
    return Object.freeze({uri, reason, revoked_at:this.now()});
  }
  get(uri) {
    const record = this.records.get(uri);
    if (!record) return null;
    if (record.expires_at <= this.now()) { this.records.delete(uri); return null; }
    return record;
  }
}

export function validatePeerAnnouncement(peer, {anchorIds = [], now = Math.floor(Date.now()/1000)} = {}) {
  if (!peer || !isU32(peer.gateway_id) || anchorIds.includes(peer.gateway_id)) fail("ERR_PEER_GATEWAY_ID");
  if (!(peer.pubkey_ed25519 instanceof Uint8Array) || peer.pubkey_ed25519.length !== 32) fail("ERR_PEER_PUBLIC_KEY");
  if (!Number.isInteger(peer.key_epoch) || peer.key_epoch < 1 || peer.key_epoch > 0xffffffff) fail("ERR_PEER_KEY_EPOCH");
  if (!Array.isArray(peer.cartridges) || !Array.isArray(peer.capabilities)) fail("ERR_PEER_DESCRIPTOR");
  if (typeof peer.adapter_id !== "string" || !peer.adapter_id || !isU64Safe(peer.expires_at) || peer.expires_at <= now) fail("ERR_PEER_EXPIRY");
  const scopes = new CapabilitySet(peer.capabilities);
  return Object.freeze({...peer, pubkey_ed25519:new Uint8Array(peer.pubkey_ed25519), capabilities:scopes.list()});
}

export class AdapterHub {
  constructor({adapters = [], dedupeMs = 60000, maxQueue = 256, nowMs = () => Date.now()} = {}) {
    this.adapters = new Map(); this.dedupeMs = dedupeMs; this.maxQueue = maxQueue; this.nowMs = nowMs;
    this.seen = new Map(); this.queue = [];
    for (const adapter of adapters) this.addAdapter(adapter);
  }
  addAdapter(adapter) {
    if (!adapter || typeof adapter.adapter_id !== "string" || !adapter.adapter_id ||
        !Number.isInteger(adapter.max_frame_bytes) || adapter.max_frame_bytes < 19 ||
        typeof adapter.send !== "function" || typeof adapter.close !== "function") fail("ERR_ADAPTER_CONTRACT");
    if (this.adapters.has(adapter.adapter_id)) fail("ERR_ADAPTER_DUPLICATE");
    this.adapters.set(adapter.adapter_id, adapter);
  }
  accept(frame, metadata = {}) {
    const data = new Uint8Array(bytes(frame));
    if (data.length !== 13 && data.length !== 19) fail("ERR_FRAME_LENGTH");
    const now = this.nowMs();
    for (const [key, at] of this.seen) if (now - at >= this.dedupeMs) this.seen.delete(key);
    const key = hex(sha256Bytes(data));
    if (this.seen.has(key)) return false;
    this.seen.set(key, now);
    if (this.seen.size > 4096) {
      const oldest = this.seen.keys().next().value;
      this.seen.delete(oldest);
    }
    const item = Object.freeze({frame:data, adapter_id:String(metadata.adapter_id || "unknown"),
      received_at:metadata.received_at ?? Math.floor(now/1000),
      rssi_dbm:metadata.rssi_dbm ?? null, snr_db:metadata.snr_db ?? null});
    if (this.queue.length >= this.maxQueue) this.queue.shift();
    this.queue.push(item);
    return true;
  }
  dequeue() { return this.queue.shift() || null; }
  async send(frame, peerGatewayId = null, adapterId = null) {
    const data = bytes(frame);
    if (data.length !== 13 && data.length !== 19) fail("ERR_FRAME_LENGTH");
    const targets = adapterId ? [this.adapters.get(adapterId)].filter(Boolean) : [...this.adapters.values()];
    if (!targets.length) fail("ERR_ADAPTER_NOT_FOUND");
    for (const adapter of targets) {
      if (data.length > adapter.max_frame_bytes) fail("ERR_ADAPTER_MTU");
      await adapter.send(new Uint8Array(data), peerGatewayId);
    }
  }
  async close() { await Promise.all([...this.adapters.values()].map(a => a.close())); this.adapters.clear(); }
}
