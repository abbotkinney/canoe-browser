import test from "node:test";
import assert from "node:assert/strict";
import { webcrypto } from "node:crypto";
import { createSignedPeerAnnouncement, verifyPeerAnnouncement, LWebRTCDataChannelMesh } from "../webrtc-mesh-adapter.js";
import { AdapterHub } from "../node-runtime.js";

const bytesToHex = b => Array.from(new Uint8Array(b),x=>x.toString(16).padStart(2,"0")).join("");
async function identity(gatewayId) {
  const pair=await webcrypto.subtle.generateKey({name:"Ed25519"},false,["sign","verify"]);
  const pub=new Uint8Array(await webcrypto.subtle.exportKey("raw",pair.publicKey));
  const fingerprint=bytesToHex(await webcrypto.subtle.digest("SHA-256",pub));
  const descriptor={gateway_id:gatewayId,key_epoch:1,fingerprint,pubkey_ed25519:pub,cartridges:[[0x1234,0x5678]],can_relay:false};
  return {
    getIdentity:()=>descriptor,
    identityProvider:{
      sign:async(domain,payload)=>{
        const prefix=new TextEncoder().encode(domain),message=new Uint8Array(prefix.length+1+payload.length);
        message.set(prefix);message[prefix.length]=0;message.set(payload,prefix.length+1);
        return new Uint8Array(await webcrypto.subtle.sign({name:"Ed25519"},pair.privateKey,message));
      }
    },
    descriptor
  };
}
class MockChannel {
  constructor(){this.readyState="connecting";this.bufferedAmount=0;this.sent=[];}
  send(data){this.sent.push(data);}
  open(){this.readyState="open";this.onopen?.();}
  deliver(data){this.onmessage?.({data});}
}
class MockPeerConnection {
  static instances=[];
  constructor(config){this.config=config;this.connectionState="new";this.channel=new MockChannel();this.localDescription=null;MockPeerConnection.instances.push(this);}
  createDataChannel(){return this.channel;}
  async createOffer(){return {type:"offer",sdp:"offer-sdp"};}
  async createAnswer(){return {type:"answer",sdp:"answer-sdp"};}
  async setLocalDescription(d){this.localDescription=d;}
  async setRemoteDescription(d){this.remoteDescription=d;}
  async addIceCandidate(c){this.lastCandidate=c;}
  close(){this.connectionState="closed";}
}

test("peer announcement is signed, fingerprint-pinned and expires",async()=>{
  const node=await identity(10);
  const announcement=await createSignedPeerAnnouncement({nodeRuntime:node,now:()=>1000});
  const checked=await verifyPeerAnnouncement(announcement,{verifyPinnedKey:async d=>d.gateway_id===10,now:()=>1001});
  assert.equal(checked.gateway_id,10);
  await assert.rejects(()=>verifyPeerAnnouncement({...announcement,can_relay:true},{verifyPinnedKey:async()=>true,now:()=>1001}),/signature invalid/);
  await assert.rejects(()=>verifyPeerAnnouncement(announcement,{verifyPinnedKey:async()=>true,now:()=>1200}),/expired/);
});

test("WebRTC mesh uses authenticated signaling and preserves RP13 frame bytes",async()=>{
  MockPeerConnection.instances.length=0;
  const local=await identity(10),remote=await identity(20);
  const remoteAnnouncement=await createSignedPeerAnnouncement({nodeRuntime:remote});
  const sent=[],handlers=[];
  const mesh=new LWebRTCDataChannelMesh({
    nodeRuntime:local,
    sendSignal:async m=>sent.push(m),
    subscribeSignals:async handler=>{handlers.push(handler);return ()=>{};},
    verifyPinnedKey:async d=>d.gateway_id===20,
    sentinelAuthorize:async()=>true,crawlwayObserve:async()=>{},
    rtcConfiguration:{iceServers:[{urls:"stun:stun.example.test:3478"},{urls:"turn:turn.example.test:3478",username:"u",credential:"p"}]},
    RTCPeerConnectionImpl:MockPeerConnection
  });
  await mesh.start();
  assert.equal(mesh.adapter_id,"webrtc-datachannel");
  assert.equal(mesh.max_frame_bytes,19);
  assert.equal(typeof mesh.receive,"function");
  assert.equal(sent[0].op,"announce");
  const state=await mesh.connect(remoteAnnouncement);
  assert.equal(sent[1].op,"offer");
  assert.equal(sent[1].to,20);
  assert.equal(state.pc.config.iceServers.length,2);
  state.channel.open();
  const frame=new Uint8Array(13);frame[0]=0x40;
  await mesh.send(frame,20);
  assert.deepEqual(new Uint8Array(state.channel.sent[0]),frame);
  const iterator=mesh.receive();
  const pending=iterator.next();
  state.channel.deliver(frame.buffer);
  const received=await pending;
  assert.equal(received.done,false);
  assert.deepEqual(received.value.frame,frame);
  assert.equal(received.value.peer_gateway_id,20);
  await assert.rejects(()=>mesh.send(20,new Uint8Array(12)),/canonical/);
  await mesh.stop();
  assert.equal((await iterator.next()).done,true);
});

test("WebRTC DataChannel frames enter Canoe AdapterHub deduplication and admission",async()=>{
  const local=await identity(10),remote=await identity(20);
  const announcement=await createSignedPeerAnnouncement({nodeRuntime:remote});
  const mesh=new LWebRTCDataChannelMesh({
    nodeRuntime:local,sendSignal:async()=>{},subscribeSignals:async()=>()=>{},
    verifyPinnedKey:async()=>true,sentinelAuthorize:async()=>true,crawlwayObserve:async()=>{},
    rtcConfiguration:{iceServers:[{urls:"stun:stun.example.test"},{urls:"turn:turn.example.test",username:"u",credential:"p"}]},
    RTCPeerConnectionImpl:MockPeerConnection
  });
  const hub=new AdapterHub({adapters:[mesh]});
  const received=new Promise(resolve=>hub.start({onFrame:resolve}));
  await mesh.start();
  const state=await mesh.connect(announcement);
  state.channel.open();
  const frame=new Uint8Array(13);frame[0]=0x40;
  state.channel.deliver(frame.buffer);
  const item=await received;
  assert.equal(item.adapter_id,"webrtc-datachannel");
  assert.deepEqual(item.frame,frame);
  await hub.close();
});

test("receiver verifies signed SDP and answers a targeted offer",async()=>{
  const sender=await identity(10),receiver=await identity(20);
  const sent=[];
  const senderMesh=new LWebRTCDataChannelMesh({
    nodeRuntime:sender,sendSignal:async m=>sent.push(m),subscribeSignals:async()=>()=>{},
    verifyPinnedKey:async()=>true,sentinelAuthorize:async()=>true,crawlwayObserve:async()=>{},
    rtcConfiguration:{iceServers:[{urls:"stun:stun.example.test"},{urls:"turn:turn.example.test",username:"u",credential:"p"}]},
    RTCPeerConnectionImpl:MockPeerConnection
  });
  const announcement=await createSignedPeerAnnouncement({nodeRuntime:receiver});
  const receiverSent=[];
  const receiverMesh=new LWebRTCDataChannelMesh({
    nodeRuntime:receiver,sendSignal:async m=>receiverSent.push(m),subscribeSignals:async()=>()=>{},
    verifyPinnedKey:async d=>d.gateway_id===10,sentinelAuthorize:async()=>true,crawlwayObserve:async()=>{},
    rtcConfiguration:{iceServers:[{urls:"stun:stun.example.test"},{urls:"turn:turn.example.test",username:"u",credential:"p"}]},
    RTCPeerConnectionImpl:MockPeerConnection
  });
  await senderMesh.start();
  await senderMesh.connect(announcement);
  const offer=sent.find(m=>m.op==="offer");
  await receiverMesh.handleSignal({...offer,type:"rpj.signal"});
  assert.equal(receiverSent.at(-1).op,"answer");
  assert.equal(receiverSent.at(-1).to,10);
  assert.equal(typeof receiverSent.at(-1).signature,"string");
  await senderMesh.stop();
  await receiverMesh.stop();
});

test("higher gateway ID cannot initiate a competing offer",async()=>{
  const local=await identity(20),remote=await identity(10);
  const remoteAnnouncement=await createSignedPeerAnnouncement({nodeRuntime:remote});
  const mesh=new LWebRTCDataChannelMesh({
    nodeRuntime:local,sendSignal:async()=>{},subscribeSignals:async()=>()=>{},
    verifyPinnedKey:async()=>true,sentinelAuthorize:async()=>true,crawlwayObserve:async()=>{},rtcConfiguration:{iceServers:[{urls:"stun:stun.example.test"},{urls:"turn:turn.example.test",username:"u",credential:"p"}]},
    RTCPeerConnectionImpl:MockPeerConnection
  });
  await assert.rejects(()=>mesh.connect(remoteAnnouncement),/lower gateway ID/);
});
