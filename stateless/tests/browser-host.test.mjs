import test from "node:test";
import assert from "node:assert/strict";
import {webcrypto} from "node:crypto";
import {provisionBrowserIdentity,createBrowserNodeHost,createBrowserLWebNode,createRPJSessionBridge,createCanoeMeshBootstrap} from "../browser-host.js";
import {readFileSync} from "node:fs";
const fixture=JSON.parse(readFileSync(new URL("../lweb-spec-v1.json",import.meta.url),"utf8"));
const crypto=webcrypto;
const tableHash=0xed5de7e1,dictCrc32=0x0cbef5b8;
const fakeIndexedDB=(()=>{
  const databases=new Map();
  class FakeDatabase {
    constructor(name){this.name=name;this.stores=new Map();this.objectStoreNames={contains:n=>this.stores.has(n)};}
    createObjectStore(name){this.stores.set(name,new Map());}
    transaction(name){
      const db=this,tx={error:null,oncomplete:null,onerror:null,onabort:null,_scheduled:false,_aborted:false};
      const map=db.stores.get(name);
      const complete=()=>{if(tx._scheduled)return;tx._scheduled=true;setTimeout(()=>{if(!tx._aborted)tx.oncomplete?.()},0);};
      tx.abort=()=>{tx._aborted=true;setTimeout(()=>tx.onabort?.(),0);};
      tx.objectStore=()=>({
        get(key){const request={};setTimeout(()=>{request.result=map.get(key);request.onsuccess?.();complete();},0);return request;},
        put(value,key){map.set(key,value);complete();return {};},
        add(value,key){if(map.has(key)){tx.error=new Error("ConstraintError");tx.abort();}else{map.set(key,value);complete();}return {};}
      });
      return tx;
    }
    close(){}
  }
  return {
    open(name){const request={};setTimeout(()=>{let db=databases.get(name);const fresh=!db;if(!db){db=new FakeDatabase(name);databases.set(name,db);}request.result=db;if(fresh)request.onupgradeneeded?.();request.onsuccess?.();},0);return request;},
    deleteDatabase(name){const request={};setTimeout(()=>{databases.delete(name);request.onsuccess?.();},0);return request;}
  };
})();

test("browser host provisions a non-extractable Ed25519 identity and persists epoch/sequence state",async()=>{
  await new Promise(resolve=>{
    const request=fakeIndexedDB.deleteDatabase("canoe-lweb-node-v1");
    request.onsuccess=request.onerror=request.onblocked=()=>resolve();
  });
  const provisioned=await provisionBrowserIdentity({
    gateway_id:4097,cartridges:[[tableHash,dictCrc32]],anchorIds:[0,1,2,3,4,5],indexedDB:fakeIndexedDB,crypto
  });
  assert.equal(provisioned.descriptor.key_epoch,1);
  assert.equal(provisioned.descriptor.pubkey_ed25519.length,32);
  assert.match(provisioned.pinnedFingerprint,/^[0-9a-f]{64}$/);
  await assert.rejects(()=>provisionBrowserIdentity({
    gateway_id:4097,cartridges:[[tableHash,dictCrc32]],anchorIds:[0,1,2,3,4,5],indexedDB:fakeIndexedDB,crypto
  }),e=>e.code==="ERR_IDENTITY_ALREADY_PROVISIONED");

  const host=await createBrowserNodeHost({
    pinnedFingerprint:provisioned.pinnedFingerprint,activeTableHash:tableHash,
    activeDictCrc32:dictCrc32,anchorIds:[0,1,2,3,4,5],indexedDB:fakeIndexedDB,crypto
  });
  const identity=await host.identityProvider.initialize();
  assert.equal(identity.gateway_id,4097);
  const message=new Uint8Array([1,2,3]);
  const signature=await host.identityProvider.sign("canoe-host-test",message);
  assert.equal(signature.length,64);
  const publicKey=await crypto.subtle.importKey("raw",identity.pubkey_ed25519,{name:"Ed25519"},true,["verify"]);
  const prefix=new TextEncoder().encode("canoe-host-test");
  const transcript=new Uint8Array(prefix.length+1+message.length);
  transcript.set(prefix);transcript[prefix.length]=0;transcript.set(message,prefix.length+1);
  assert.equal(await crypto.subtle.verify({name:"Ed25519"},publicKey,signature,transcript),true);

  await host.close();

  const options={
    pinnedFingerprint:provisioned.pinnedFingerprint,activeTableHash:tableHash,
    activeDictCrc32:dictCrc32,anchorIds:[0,1,2,3,4,5],indexedDB:fakeIndexedDB,crypto,
    registry:fixture.registry,capabilities:["telemetry.read","resource.publish"]
  };
  const nodeHost=await createBrowserLWebNode(options);
  assert.deepEqual(nodeHost.node.resolve("lweb://ed5de7e1/g/4097"),
    {kind:"gateway",table_hash:"ed5de7e1",gateway_id:4097});
  const publication=await nodeHost.publisher.publish({
    uri:"lweb://ed5de7e1/a/5/s/1",table_hash:tableHash,dict_crc32:dictCrc32,
    gateway_id:4097,key_epoch:1,seq:1,expires_at:Math.floor(Date.now()/1000)+300,
    source_kind:"measurement"
  });
  assert.equal(publication.signature.length,64);
  await nodeHost.close();

  const restarted=await createBrowserLWebNode(options);
  assert.equal(await restarted.sequenceStore.get("4097:1"),1);
  await assert.rejects(()=>restarted.publisher.publish({
    uri:"lweb://ed5de7e1/a/5/s/1",table_hash:tableHash,dict_crc32:dictCrc32,
    gateway_id:4097,key_epoch:1,seq:1,expires_at:Math.floor(Date.now()/1000)+300,
    source_kind:"measurement"
  }),e=>e.code==="ERR_PUBLICATION_REPLAY");
  assert.equal(await restarted.epochStore.get(4097).then(v=>v.key_epoch),1);
  await restarted.close();

  const wrongPin=await createBrowserNodeHost({
    pinnedFingerprint:"0".repeat(64),activeTableHash:tableHash,
    activeDictCrc32:dictCrc32,anchorIds:[0,1,2,3,4,5],indexedDB:fakeIndexedDB,crypto
  });
  await assert.rejects(()=>wrongPin.identityProvider.initialize(),e=>e.code==="ERR_IDENTITY_PIN_MISMATCH");
  await wrongPin.close();
  await new Promise(resolve=>{
    const request=fakeIndexedDB.deleteDatabase("canoe-lweb-node-v1");
    request.onsuccess=request.onerror=request.onblocked=()=>resolve();
  });
});


test("browser RPJ bridge redeems a one-use code and delegates signing to the host",async()=>{
  const calls=[];
  const frame=new Uint8Array(13);frame[0]=0x40;
  const encoded=Buffer.from(frame).toString("base64");
  const fetchImpl=async(url,options)=>{
    calls.push({url,options});
    if(url.endsWith("/v1/session"))return {ok:true,status:201,json:async()=>({
      token:"short-lived-session-token-value",token_type:"Bearer",expires_at:1600,
      node_id:7,gateway_id:4097,scopes:["read","publish","signal"]
    })};
    return {ok:true,status:200,json:async()=>({rpj:1,ts:1000,n:7,f:[encoded],sig:"server-signature"})};
  };
  const bridge=await createRPJSessionBridge({
    apiBase:"https://mesh.example",joinCode:"operator-issued-one-time-code",
    gatewayId:4097,fetchImpl,now:()=>1000
  });
  assert.equal(bridge.nodeId,7);
  assert.equal(await bridge.tokenProvider(),"short-lived-session-token-value");
  const envelope=await bridge.signEnvelope(frame);
  assert.equal(envelope.f[0],encoded);
  assert.equal(calls[1].url,"https://mesh.example/v1/sign");
  assert.equal(calls[1].options.headers.Authorization,"Bearer short-lived-session-token-value");
  bridge.close();
  await assert.rejects(()=>bridge.tokenProvider(),e=>e.code==="ERR_RPJ_SESSION_CLOSED");
});


test("shareable browser mesh bootstrap composes a provisioned node and policy hooks",async()=>{
  await new Promise(resolve=>{
    const request=fakeIndexedDB.deleteDatabase("canoe-lweb-node-v1");
    request.onsuccess=request.onerror=request.onblocked=()=>resolve();
  });
  const provisioned=await provisionBrowserIdentity({
    gateway_id:5001,cartridges:[[tableHash,dictCrc32]],anchorIds:[0,1,2,3,4,5],
    indexedDB:fakeIndexedDB,crypto
  });
  const bootstrap=await createCanoeMeshBootstrap({
    pinnedFingerprint:provisioned.pinnedFingerprint,activeTableHash:tableHash,
    activeDictCrc32:dictCrc32,registry:fixture.registry,anchorIds:[0,1,2,3,4,5],
    capabilities:["telemetry.read"],apiBase:"https://mesh.example",
    streamUrl:"wss://mesh.example/v1/stream",joinCode:"one-time-operator-join-code",
    verifyPinnedKey:async()=>true,sentinelAuthorize:async()=>true,crawlwayObserve:async()=>{},
    rtcConfiguration:{iceServers:[{urls:"stun:stun.example.test"},{urls:"turn:turn.example.test",username:"u",credential:"p"}]},
    indexedDB:fakeIndexedDB,crypto
  });
  assert.equal(bootstrap.nodeRuntime.getIdentity().gateway_id,5001);
  assert.equal(bootstrap.streamUrl,"wss://mesh.example/v1/stream");
  await bootstrap.close();
  await new Promise(resolve=>{
    const request=fakeIndexedDB.deleteDatabase("canoe-lweb-node-v1");
    request.onsuccess=request.onerror=request.onblocked=()=>resolve();
  });
});
