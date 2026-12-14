/* Host-injected LWeb node identity, publication, and transport contracts.
 * RP13 (13 B) and RP13E (19 B) application frames remain opaque and unchanged.
 */
import { resolveReference } from "./lweb-spec-v1.js";
import { sha256Bytes } from "./sha256.js";

export const CAPABILITIES = Object.freeze(["telemetry.read","resource.publish","bridge.forward","radio.reconfigure","keys.rotate","sos.transmit"]);
const PRIVILEGED = new Set(["bridge.forward","radio.reconfigure","keys.rotate","sos.transmit"]);
const enc = new TextEncoder();
const asBytes = value => value instanceof Uint8Array ? value : new Uint8Array(value);
const hex = value => Array.from(value, b => b.toString(16).padStart(2,"0")).join("");
const u32 = n => Number.isInteger(n) && n >= 0 && n <= 0xffffffff;
const safeTime = n => Number.isSafeInteger(n) && n >= 0;

export class LWebNodeError extends Error {
  constructor(code) { super(code); this.name = "LWebNodeError"; this.code = code; }
}
const fail = code => { throw new LWebNodeError(code); };

export function publicationSigningBytes(pub) {
  const canonical = {
    uri: pub.uri, table_hash: pub.table_hash >>> 0, dict_crc32: pub.dict_crc32 >>> 0,
    gateway_id: pub.gateway_id >>> 0, key_epoch: pub.key_epoch >>> 0, seq: pub.seq,
    expires_at: pub.expires_at, source_kind: pub.source_kind,
    envelope_19_hex: pub.envelope_19 == null ? null : hex(asBytes(pub.envelope_19))
  };
  return enc.encode(JSON.stringify(canonical));
}

export function validateDeviceDescriptor(d, {pinnedFingerprint,activeTableHash,activeDictCrc32,anchorIds=[]} = {}) {
  if (!d || typeof d !== "object") fail("ERR_IDENTITY_DESCRIPTOR");
  if (!u32(d.gateway_id) || anchorIds.includes(d.gateway_id)) fail("ERR_GATEWAY_ID");
  if (!(d.pubkey_ed25519 instanceof Uint8Array) || d.pubkey_ed25519.length !== 32) fail("ERR_PUBLIC_KEY");
  if (!Number.isInteger(d.key_epoch) || d.key_epoch < 1 || d.key_epoch > 0xffffffff) fail("ERR_KEY_EPOCH");
  if (!Array.isArray(d.cartridges) || !d.cartridges.some(p => Array.isArray(p) && p.length === 2 && p[0] === (activeTableHash >>> 0) && p[1] === (activeDictCrc32 >>> 0))) fail("ERR_CARTRIDGE_BINDING");
  if (typeof d.can_relay !== "boolean") fail("ERR_RELAY_AUTHORITY");
  if (d.expires_at !== undefined && (!safeTime(d.expires_at) || d.expires_at === 0)) fail("ERR_IDENTITY_EXPIRY");
  const fingerprint = hex(sha256Bytes(d.pubkey_ed25519));
  if (typeof pinnedFingerprint !== "string" || fingerprint !== pinnedFingerprint.toLowerCase()) fail("ERR_IDENTITY_PIN_MISMATCH");
  return Object.freeze({
    gateway_id:d.gateway_id, pubkey_ed25519:new Uint8Array(d.pubkey_ed25519), key_epoch:d.key_epoch,
    cartridges:Object.freeze(d.cartridges.map(p=>Object.freeze([p[0]>>>0,p[1]>>>0]))),
    can_relay:d.can_relay, ...(d.expires_at === undefined ? {} : {expires_at:d.expires_at}), fingerprint
  });
}

export class MemoryEpochStore {
  constructor() { this.values = new Map(); }
  async get(gatewayId) { return this.values.get(gatewayId) || null; }
  async set(gatewayId,value) { this.values.set(gatewayId,Object.freeze({...value})); }
}

export class DeviceIdentityProvider {
  constructor(hostProvider,options) {
    if (!hostProvider || typeof hostProvider.descriptor !== "function" || typeof hostProvider.sign !== "function") fail("ERR_IDENTITY_PROVIDER");
    if (!options?.epochStore || typeof options.epochStore.get !== "function" || typeof options.epochStore.set !== "function") fail("ERR_EPOCH_STORE_REQUIRED");
    this.host=hostProvider; this.options=options; this.identity=null;
  }
  async initialize(now=Math.floor(Date.now()/1000)) {
    const descriptor=await this.host.descriptor();
    const checked=validateDeviceDescriptor(descriptor,this.options);
    if (checked.expires_at !== undefined && checked.expires_at <= now) fail("ERR_IDENTITY_EXPIRED");
    const epochRecord={key_epoch:checked.key_epoch,fingerprint:checked.fingerprint};
    if (typeof this.options.epochStore.checkAndSetEpoch==="function") {
      if (!await this.options.epochStore.checkAndSetEpoch(checked.gateway_id,epochRecord)) fail("ERR_KEY_EPOCH_ROLLBACK");
    } else {
      const previous=await this.options.epochStore.get(checked.gateway_id);
      if (previous && (checked.key_epoch < previous.key_epoch ||
        (checked.key_epoch === previous.key_epoch && checked.fingerprint !== previous.fingerprint))) fail("ERR_KEY_EPOCH_ROLLBACK");
      if (!previous || checked.key_epoch > previous.key_epoch) await this.options.epochStore.set(checked.gateway_id,epochRecord);
    }
    this.identity=checked;
    return checked;
  }
  getDescriptor() { if (!this.identity) fail("ERR_IDENTITY_NOT_INITIALIZED"); return this.identity; }
  async sign(domain,payload) {
    const identity=this.getDescriptor();
    if (identity.expires_at !== undefined && identity.expires_at <= Math.floor(Date.now()/1000)) fail("ERR_IDENTITY_EXPIRED");
    const prefix=enc.encode(String(domain)),body=asBytes(payload),transcript=new Uint8Array(prefix.length+1+body.length);
    transcript.set(prefix); transcript[prefix.length]=0; transcript.set(body,prefix.length+1);
    const signature=asBytes(await this.host.sign(transcript));
    if (signature.length!==64) fail("ERR_SIGNATURE_LENGTH");
    return new Uint8Array(signature);
  }
}

export class CapabilitySet {
  constructor(scopes=[]) {
    const values=new Set(scopes);
    for (const scope of values) if (!CAPABILITIES.includes(scope)) fail("ERR_UNKNOWN_CAPABILITY");
    this._scopes=values;
  }
  has(scope) { return this._scopes.has(scope); }
  require(scope) { if (!this.has(scope)) fail("ERR_CAPABILITY_DENIED"); }
  list() { return Object.freeze([...this._scopes].sort()); }
}
export async function authorizePrivilegedOperation(scope,capabilities,identityProvider,hostConfirm) {
  if (!PRIVILEGED.has(scope)) fail("ERR_NOT_PRIVILEGED_SCOPE");
  capabilities.require(scope);
  const identity=identityProvider.getDescriptor();
  if (scope==="bridge.forward" && !identity.can_relay) fail("ERR_RELAY_NOT_AUTHORIZED");
  if (typeof hostConfirm!=="function" || await hostConfirm(scope,identity)!==true) fail("ERR_HOST_CONFIRMATION_REQUIRED");
  return true;
}

export function createNodeRegistryView(registry,identity,tableHash,anchorIds=[]) {
  if (!identity || !u32(identity.gateway_id) || anchorIds.includes(identity.gateway_id)) fail("ERR_GATEWAY_ID");
  const tableKey=(tableHash>>>0).toString(16).padStart(8,"0");
  const table=registry?.tables?.[tableKey];
  if (!table) fail("ERR_PUBLICATION_URI_TABLE");
  if (!identity.cartridges?.some(pair=>pair[0]===(tableHash>>>0))) fail("ERR_CARTRIDGE_BINDING");
  return Object.freeze({...registry,tables:Object.freeze({...registry.tables,[tableKey]:Object.freeze({
    ...table,gateway_ids:Object.freeze([...new Set([...(table.gateway_ids||[]),identity.gateway_id])])
  })})});
}

export class LWebNodeRuntime {
  constructor({identityProvider,registry,tableHash,dictCrc32,anchorIds=[],capabilities=[]}={}) {
    if (!identityProvider || !registry) fail("ERR_NODE_RUNTIME_CONFIG");
    this.identityProvider=identityProvider; this.registry=registry; this.tableHash=tableHash>>>0;
    this.dictCrc32=dictCrc32>>>0; this.anchorIds=anchorIds;
    this.capabilities=capabilities instanceof CapabilitySet?capabilities:new CapabilitySet(capabilities);
    this.registryView=null;
  }
  async initialize(now=Math.floor(Date.now()/1000)) {
    const identity=await this.identityProvider.initialize(now);
    if (!identity.cartridges.some(pair=>pair[0]===this.tableHash && pair[1]===this.dictCrc32)) fail("ERR_CARTRIDGE_BINDING");
    this.registryView=createNodeRegistryView(this.registry,identity,this.tableHash,this.anchorIds);
    return identity;
  }
  resolve(uri) {
    if (!this.registryView) fail("ERR_NODE_NOT_INITIALIZED");
    return resolveReference(uri,this.registryView);
  }
  getIdentity() { return this.identityProvider.getDescriptor(); }
}

export class MemorySequenceStore {
  constructor() { this.values=new Map(); }
  async get(key) { return this.values.get(key)||0; }
  async set(key,value) { this.values.set(key,value); }
}

export class ResourcePublisher {
  constructor({identityProvider,capabilities=[],registry,tableHash,dictCrc32,anchorIds=[],replayStore,now=()=>Math.floor(Date.now()/1000)}={}) {
    if (!identityProvider || !registry || !replayStore || typeof replayStore.get!=="function" || typeof replayStore.set!=="function") fail("ERR_PUBLISHER_CONFIG");
    this.identityProvider=identityProvider;
    this.capabilities=capabilities instanceof CapabilitySet?capabilities:new CapabilitySet(capabilities);
    this.registry=registry; this.tableHash=tableHash>>>0; this.dictCrc32=dictCrc32>>>0;
    this.anchorIds=anchorIds; this.replayStore=replayStore; this.now=now; this.records=new Map();
  }
  async publish(input) {
    this.capabilities.require("resource.publish");
    const identity=this.identityProvider.getDescriptor();
    if (identity.expires_at !== undefined && identity.expires_at <= this.now()) fail("ERR_IDENTITY_EXPIRED");
    if (input.table_hash!==this.tableHash || input.dict_crc32!==this.dictCrc32) fail("ERR_PUBLICATION_CARTRIDGE");
    if (input.gateway_id!==identity.gateway_id || input.key_epoch!==identity.key_epoch) fail("ERR_PUBLICATION_IDENTITY");
    if (!Number.isSafeInteger(input.seq) || input.seq<1 || !safeTime(input.expires_at) || input.expires_at<=this.now()) fail("ERR_PUBLICATION_EXPIRY_OR_SEQUENCE");
    if (input.source_kind!=="measurement" && input.source_kind!=="analysis") fail("ERR_PUBLICATION_PROVENANCE");
    const tableKey=this.tableHash.toString(16).padStart(8,"0");
    const localRegistry=createNodeRegistryView(this.registry,identity,this.tableHash,this.anchorIds);
    const resolved=resolveReference(input.uri,localRegistry);
    if (resolved.table_hash!==tableKey) fail("ERR_PUBLICATION_URI_TABLE");
    if (resolved.kind==="gateway" && resolved.gateway_id!==identity.gateway_id) fail("ERR_PUBLICATION_GATEWAY_OWNERSHIP");
    if (input.envelope_19!=null && asBytes(input.envelope_19).length!==19) fail("ERR_PUBLICATION_FRAME_LENGTH");
    const seqKey=identity.gateway_id+":"+identity.key_epoch,previous=await this.replayStore.get(seqKey);
    if (!Number.isSafeInteger(previous) || previous<0 || input.seq<=previous) fail("ERR_PUBLICATION_REPLAY");
    const recordData={
      uri:input.uri,table_hash:this.tableHash,dict_crc32:this.dictCrc32,gateway_id:identity.gateway_id,
      key_epoch:identity.key_epoch,seq:input.seq,expires_at:input.expires_at,source_kind:input.source_kind,
      envelope_19:input.envelope_19==null?null:new Uint8Array(asBytes(input.envelope_19))
    };
    const signature=await this.identityProvider.sign("lweb-resource-publication-v1",publicationSigningBytes(recordData));
    if (typeof this.replayStore.claim==="function") {
      if (!await this.replayStore.claim(seqKey,input.seq)) fail("ERR_PUBLICATION_REPLAY");
    } else {
      await this.replayStore.set(seqKey,input.seq);
    }
    const record=Object.freeze({...recordData,signature});
    this.records.set(input.uri,record);
    return record;
  }
  revoke(uri,reason) {
    this.capabilities.require("resource.publish");
    if (typeof uri!=="string" || typeof reason!=="string" || !reason.trim()) fail("ERR_REVOKE_ARGUMENT");
    this.records.delete(uri);
    return Object.freeze({uri,reason,revoked_at:this.now()});
  }
  get(uri) {
    const record=this.records.get(uri);
    if (!record) return null;
    if (record.expires_at<=this.now()) { this.records.delete(uri); return null; }
    return record;
  }
}

export function validatePeerAnnouncement(peer,{anchorIds=[],now=Math.floor(Date.now()/1000)}={}) {
  if (!peer || !u32(peer.gateway_id) || anchorIds.includes(peer.gateway_id)) fail("ERR_PEER_GATEWAY_ID");
  if (!(peer.pubkey_ed25519 instanceof Uint8Array) || peer.pubkey_ed25519.length!==32) fail("ERR_PEER_PUBLIC_KEY");
  if (!Number.isInteger(peer.key_epoch) || peer.key_epoch<1 || peer.key_epoch>0xffffffff) fail("ERR_PEER_KEY_EPOCH");
  if (!Array.isArray(peer.cartridges) || !Array.isArray(peer.capabilities)) fail("ERR_PEER_DESCRIPTOR");
  if (typeof peer.adapter_id!=="string" || !peer.adapter_id || !safeTime(peer.expires_at) || peer.expires_at<=now) fail("ERR_PEER_EXPIRY");
  const scopes=new CapabilitySet(peer.capabilities);
  return Object.freeze({...peer,pubkey_ed25519:new Uint8Array(peer.pubkey_ed25519),capabilities:scopes.list()});
}

export class AdapterHub {
  constructor({adapters=[],dedupeMs=60000,maxQueue=256,nowMs=()=>Date.now()}={}) {
    if (!Number.isInteger(maxQueue) || maxQueue<1) fail("ERR_QUEUE_BOUND");
    this.adapters=new Map(); this.dedupeMs=dedupeMs; this.maxQueue=maxQueue; this.nowMs=nowMs;
    this.seen=new Map(); this.queue=[]; this.running=false; this.tasks=[]; this.lastErrors=[]; this.counters=new Map();
    for (const adapter of adapters) this.addAdapter(adapter);
  }
  counter(adapterId) {
    if (!this.counters.has(adapterId)) this.counters.set(adapterId,{
      app_tx_bytes:0,app_rx_bytes:0,adapter_overhead_tx_bytes:0,adapter_overhead_rx_bytes:0,
      phy_overhead_tx_bytes:0,phy_overhead_rx_bytes:0,ack_tx_bytes:0,ack_rx_bytes:0,
      retries_tx:0,retries_rx:0,airtime_tx_ms:0,airtime_rx_ms:0
    });
    return this.counters.get(adapterId);
  }
  snapshotCounters() {
    return Object.freeze(Object.fromEntries([...this.counters].map(([id,c])=>[id,Object.freeze({...c})])));
  }
  addAccounting(counter,metadata,direction) {
    const suffix=direction==="tx"?"tx":"rx";
    const fields=[
      ["adapter_overhead_"+suffix+"_bytes","adapter_overhead_bytes"],
      ["phy_overhead_"+suffix+"_bytes","phy_overhead_bytes"],
      ["ack_"+suffix+"_bytes","ack_bytes"],
      ["retries_"+suffix,"retries"],
      ["airtime_"+suffix+"_ms","airtime_ms"]
    ];
    for (const [target,source] of fields) {
      const value=metadata?.[source]??0;
      if (!Number.isFinite(value) || value<0) fail("ERR_ADAPTER_ACCOUNTING");
      counter[target]+=value;
    }
  }
  addAdapter(adapter) {
    if (!adapter || typeof adapter.adapter_id!=="string" || !adapter.adapter_id ||
      !Number.isInteger(adapter.max_frame_bytes) || adapter.max_frame_bytes<19 ||
      typeof adapter.send!=="function" || typeof adapter.close!=="function") fail("ERR_ADAPTER_CONTRACT");
    if (this.adapters.has(adapter.adapter_id)) fail("ERR_ADAPTER_DUPLICATE");
    this.adapters.set(adapter.adapter_id,adapter);
  }
  accept(frame,metadata={}) {
    const data=new Uint8Array(asBytes(frame));
    if (data.length!==13 && data.length!==19) fail("ERR_FRAME_LENGTH");
    const now=this.nowMs();
    const adapterId=String(metadata.adapter_id||"unknown"),counter=this.counter(adapterId);
    // Count every physical receive, including duplicate copies heard on other links.
    counter.app_rx_bytes+=data.length;
    this.addAccounting(counter,metadata,"rx");
    for (const [key,at] of this.seen) if (now-at>=this.dedupeMs) this.seen.delete(key);
    const key=hex(sha256Bytes(data));
    if (this.seen.has(key)) return false;
    this.seen.set(key,now);
    if (this.seen.size>4096) this.seen.delete(this.seen.keys().next().value);
    const item=Object.freeze({frame:data,adapter_id:adapterId,
      received_at:metadata.received_at??Math.floor(now/1000),rssi_dbm:metadata.rssi_dbm??null,snr_db:metadata.snr_db??null});
    if (this.queue.length>=this.maxQueue) this.queue.shift();
    this.queue.push(item);
    return true;
  }
  dequeue() { return this.queue.shift()||null; }
  async send(frame,peerGatewayId=null,adapterId=null) {
    const data=asBytes(frame);
    if (data.length!==13 && data.length!==19) fail("ERR_FRAME_LENGTH");
    const targets=adapterId?[this.adapters.get(adapterId)].filter(Boolean):[...this.adapters.values()];
    if (!targets.length) fail("ERR_ADAPTER_NOT_FOUND");
    for (const adapter of targets) {
      if (data.length>adapter.max_frame_bytes) fail("ERR_ADAPTER_MTU");
      const accounting=await adapter.send(new Uint8Array(data),peerGatewayId);
      const counter=this.counter(adapter.adapter_id);
      counter.app_tx_bytes+=data.length;
      this.addAccounting(counter,accounting||{},"tx");
    }
  }
  async start({onFrame=()=>{},onPeer=()=>{},anchorIds=[]}={}) {
    if (this.running) fail("ERR_ADAPTER_ALREADY_STARTED");
    this.running=true; this.tasks=[]; this.lastErrors=[];
    for (const adapter of this.adapters.values()) {
      if (typeof adapter.receive==="function") this.tasks.push((async()=>{
        try {
          for await (const item of adapter.receive()) {
            if (!this.running) break;
            const frame=Array.isArray(item)?item[0]:item.frame;
            const link=Array.isArray(item)?(item[1]||{}):item;
            if (this.accept(frame,{...link,adapter_id:adapter.adapter_id})) await onFrame(this.queue[this.queue.length-1]);
          }
        } catch(error) { this.lastErrors.push({adapter_id:adapter.adapter_id,kind:"receive",error}); }
      })());
      if (typeof adapter.discover==="function") this.tasks.push((async()=>{
        try {
          for await (const announcement of adapter.discover()) {
            if (!this.running) break;
            await onPeer(validatePeerAnnouncement({...announcement,adapter_id:adapter.adapter_id},{anchorIds}));
          }
        } catch(error) { this.lastErrors.push({adapter_id:adapter.adapter_id,kind:"discovery",error}); }
      })());
    }
  }
  async close() {
    this.running=false;
    await Promise.all([...this.adapters.values()].map(a=>a.close()));
    await Promise.all(this.tasks);
    this.adapters.clear();
  }
}
