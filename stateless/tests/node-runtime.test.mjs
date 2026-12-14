import test from "node:test";
import assert from "node:assert/strict";
import {DeviceIdentityProvider,CapabilitySet,ResourcePublisher,AdapterHub,MemorySequenceStore,MemoryEpochStore,LWebNodeRuntime,authorizePrivilegedOperation,validateDeviceDescriptor,validatePeerAnnouncement} from "../node-runtime.js";
import {readFileSync} from "node:fs";
const fixture=JSON.parse(readFileSync(new URL("../lweb-spec-v1.json",import.meta.url),"utf8"));
const tableHash=0xed5de7e1,dictCrc32=0x0cbef5b8;
const pubkey=new Uint8Array(32).fill(7);
const fingerprint=""; // populated by a deterministic local test hash below
const hex=b=>Array.from(b,x=>x.toString(16).padStart(2,"0")).join("");
const descriptor={gateway_id:4097,pubkey_ed25519:pubkey,key_epoch:1,cartridges:[[tableHash,dictCrc32]],can_relay:false};
const provider=()=>({descriptor:async()=>descriptor,sign:async()=>new Uint8Array(64).fill(9)});
async function identity(){
 const {sha256Bytes}=await import("../sha256.js");
 const pin=hex(sha256Bytes(pubkey));
 const p=new DeviceIdentityProvider(provider(),{pinnedFingerprint:pin,activeTableHash:tableHash,activeDictCrc32:dictCrc32,anchorIds:fixture.cartridge.anchors.map(a=>a.id),epochStore:new MemoryEpochStore()});
 await p.initialize(100);
 return p;
}
test("identity fails closed on missing, locked, mismatched, or invalid host material",async()=>{
 const pin=hex((await import("../sha256.js")).sha256Bytes(pubkey));
 const options={pinnedFingerprint:pin,activeTableHash:tableHash,activeDictCrc32:dictCrc32,anchorIds:[0,1,2,3,4,5],epochStore:new MemoryEpochStore()};
 assert.throws(()=>validateDeviceDescriptor({...descriptor,gateway_id:5},options),e=>e.code==="ERR_GATEWAY_ID");
 assert.throws(()=>validateDeviceDescriptor({...descriptor,pubkey_ed25519:new Uint8Array(31)},options),e=>e.code==="ERR_PUBLIC_KEY");
 assert.throws(()=>validateDeviceDescriptor({...descriptor,cartridges:[]},options),e=>e.code==="ERR_CARTRIDGE_BINDING");
 assert.throws(()=>validateDeviceDescriptor(descriptor,{...options,pinnedFingerprint:"00".repeat(32)}),e=>e.code==="ERR_IDENTITY_PIN_MISMATCH");
 const locked=new DeviceIdentityProvider({descriptor:async()=>{throw Error("keystore locked")},sign:async()=>new Uint8Array(64)},options);
 await assert.rejects(()=>locked.initialize(100),/keystore locked/);
});
test("identity is provisioned and signed by the host; no key generation occurs here",async()=>{
 const p=await identity();assert.equal(p.getDescriptor().gateway_id,4097);
 assert.equal((await p.sign("test",new Uint8Array([1,2]))).length,64);
});
test("capabilities are default deny and unknown scopes fail closed",()=>{
 const caps=new CapabilitySet(["telemetry.read"]);assert.equal(caps.has("resource.publish"),false);
 assert.throws(()=>caps.require("resource.publish"),e=>e.code==="ERR_CAPABILITY_DENIED");
 assert.throws(()=>new CapabilitySet(["root"]),e=>e.code==="ERR_UNKNOWN_CAPABILITY");
});
test("publisher requires local typed URI, cartridge binding, capability, expiry, and monotonic sequence",async()=>{
 let now=100;const p=await identity();
 const publisher=new ResourcePublisher({identityProvider:p,capabilities:["resource.publish"],registry:fixture.registry,tableHash,dictCrc32,anchorIds:[0,1,2,3,4,5],replayStore:new MemorySequenceStore(),now:()=>now});
 const input={uri:"lweb://ed5de7e1/g/4097",table_hash:tableHash,dict_crc32:dictCrc32,gateway_id:4097,key_epoch:1,seq:1,expires_at:200,source_kind:"measurement"};
 const record=await publisher.publish(input);assert.equal(record.signature.length,64);assert.equal(record.source_kind,"measurement");
 await assert.rejects(()=>publisher.publish({...input,seq:1}),e=>e.code==="ERR_PUBLICATION_REPLAY");
 await assert.rejects(()=>publisher.publish({...input,seq:2,uri:"lweb://ed5de7e1/g/7"}),e=>e.code==="ERR_PUBLICATION_GATEWAY_OWNERSHIP");
 await assert.rejects(()=>publisher.publish({...input,seq:2,dict_crc32:1}),e=>e.code==="ERR_PUBLICATION_CARTRIDGE");
 await assert.rejects(()=>publisher.publish({...input,seq:2,expires_at:100}),e=>e.code==="ERR_PUBLICATION_EXPIRY_OR_SEQUENCE");
 now=201;assert.equal(publisher.get(input.uri),null);
});
test("publication does not advance replay high-water if host signing fails",async()=>{
 const p=await identity();p.host.sign=async()=>{throw Error("signer unavailable")};
 const publisher=new ResourcePublisher({identityProvider:p,capabilities:["resource.publish"],registry:fixture.registry,tableHash,dictCrc32,replayStore:new MemorySequenceStore(),now:()=>100});
 const input={uri:"lweb://ed5de7e1/g/4097",table_hash:tableHash,dict_crc32:dictCrc32,gateway_id:4097,key_epoch:1,seq:4,expires_at:200,source_kind:"analysis"};
 await assert.rejects(()=>publisher.publish(input),/signer unavailable/);
 p.host.sign=async()=>new Uint8Array(64).fill(9);
 assert.equal((await publisher.publish(input)).seq,4);
});
test("peer announcements expire and preserve separate gateway identity",()=>{
 const peer={gateway_id:4097,pubkey_ed25519:pubkey,key_epoch:1,cartridges:[[tableHash,dictCrc32]],capabilities:["telemetry.read"],adapter_id:"loopback",rssi_dbm:null,expires_at:200};
 assert.equal(validatePeerAnnouncement(peer,{anchorIds:[0,1,2,3,4,5],now:100}).gateway_id,4097);
 assert.throws(()=>validatePeerAnnouncement({...peer,gateway_id:1},{anchorIds:[0,1,2,3,4,5],now:100}),e=>e.code==="ERR_PEER_GATEWAY_ID");
 assert.throws(()=>validatePeerAnnouncement({...peer,expires_at:99},{now:100}),e=>e.code==="ERR_PEER_EXPIRY");
});
test("transport hub treats frames as opaque, deduplicates across adapters, and bounds queue",async()=>{
 let now=0,received=[];const adapter=(adapter_id)=>({adapter_id,max_frame_bytes:222,send:async(frame)=>{received.push([adapter_id,frame.length]);return {adapter_overhead_bytes:4,phy_overhead_bytes:12,ack_bytes:2,retries:1,airtime_ms:3}},close:async()=>{}});
 const hub=new AdapterHub({adapters:[adapter("loopback"),adapter("mesh")],dedupeMs:60000,maxQueue:2,nowMs:()=>now});
 const frame19=new Uint8Array(19).fill(0x49),frame13=new Uint8Array(13).fill(0x24);
 assert.equal(hub.accept(frame19,{adapter_id:"mesh",rssi_dbm:-90,phy_overhead_bytes:40,airtime_ms:7}),true);
 assert.equal(hub.accept(frame19,{adapter_id:"backhaul"}),false);
 assert.equal(hub.accept(frame13),true);assert.equal(hub.accept(new Uint8Array(13).fill(1)),true);
 assert.equal(hub.queue.length,2);assert.equal(hub.dequeue().frame[0],0x24);
 await hub.send(frame19);assert.deepEqual(received,[["loopback",19],["mesh",19]]);
 const counters=hub.snapshotCounters();assert.equal(counters.mesh.app_rx_bytes,19);assert.equal(counters.mesh.phy_overhead_rx_bytes,40);assert.equal(counters.backhaul.app_rx_bytes,19);assert.equal(counters.loopback.app_tx_bytes,19);assert.equal(counters.loopback.adapter_overhead_tx_bytes,4);assert.equal(counters.loopback.phy_overhead_tx_bytes,12);assert.equal(counters.loopback.ack_tx_bytes,2);assert.equal(counters.loopback.retries_tx,1);
 await assert.rejects(()=>hub.send(new Uint8Array(20)),e=>e.code==="ERR_FRAME_LENGTH");
 now=60001;assert.equal(hub.accept(frame19),true);
});

test("privileged scopes require explicit capability, relay authority, and host confirmation",async()=>{
 const p=await identity(),caps=new CapabilitySet(["bridge.forward"]);
 await assert.rejects(()=>authorizePrivilegedOperation("bridge.forward",caps,p,async()=>true),e=>e.code==="ERR_RELAY_NOT_AUTHORIZED");
 const relayDescriptor={...descriptor,can_relay:true};
 const {sha256Bytes}=await import("../sha256.js");
 const relay=new DeviceIdentityProvider(providerWith(relayDescriptor),{pinnedFingerprint:hex(sha256Bytes(pubkey)),activeTableHash:tableHash,activeDictCrc32:dictCrc32,anchorIds:[0,1,2,3,4,5],epochStore:new MemoryEpochStore()});
 await relay.initialize(100);
 await assert.rejects(()=>authorizePrivilegedOperation("bridge.forward",caps,relay,async()=>false),e=>e.code==="ERR_HOST_CONFIRMATION_REQUIRED");
 assert.equal(await authorizePrivilegedOperation("bridge.forward",caps,relay,async()=>true),true);
});
function providerWith(d){return {descriptor:async()=>d,sign:async()=>new Uint8Array(64).fill(3)}}

test("key epochs cannot roll back or change key at the same epoch",async()=>{
 const {sha256Bytes}=await import("../sha256.js"),store=new MemoryEpochStore();
 const opts={pinnedFingerprint:hex(sha256Bytes(pubkey)),activeTableHash:tableHash,activeDictCrc32:dictCrc32,anchorIds:[0,1,2,3,4,5],epochStore:store};
 const first=new DeviceIdentityProvider(provider(),opts);await first.initialize(100);
 const lower=new DeviceIdentityProvider(providerWith({...descriptor,key_epoch:0}),opts);
 await assert.rejects(()=>lower.initialize(100),e=>e.code==="ERR_KEY_EPOCH");
 const rotated=new DeviceIdentityProvider(providerWith({...descriptor,key_epoch:2,pubkey_ed25519:new Uint8Array(32).fill(8)}),{...opts,pinnedFingerprint:hex(sha256Bytes(new Uint8Array(32).fill(8)))});
 await rotated.initialize(100);
 const rollback=new DeviceIdentityProvider(provider(),opts);
 await assert.rejects(()=>rollback.initialize(100),e=>e.code==="ERR_KEY_EPOCH_ROLLBACK");
});

test("node runtime resolves its provisioned gateway locally without changing cartridge fixture",async()=>{
 const p=await identity();
 const node=new LWebNodeRuntime({identityProvider:p,registry:fixture.registry,tableHash,dictCrc32,anchorIds:[0,1,2,3,4,5],capabilities:["telemetry.read"]});
 await node.initialize(100);
 assert.deepEqual(node.resolve("lweb://ed5de7e1/g/4097"),{kind:"gateway",table_hash:"ed5de7e1",gateway_id:4097});
 assert.deepEqual(node.resolve("lweb://ed5de7e1/a/5/s/1"),{kind:"state",table_hash:"ed5de7e1",anchor_id:5,state_id:1});
 assert.throws(()=>node.resolve("lweb://ed5de7e1/g/4098"),e=>e.code==="ERR_UNKNOWN_GATEWAY");
 assert.deepEqual(fixture.registry.tables.ed5de7e1.gateway_ids,[7]);
});
