import test from "node:test";
import assert from "node:assert/strict";
import {provisionBrowserIdentity,createBrowserNodeHost,createBrowserLWebNode} from "../browser-host.js";
import {readFileSync} from "node:fs";
const fixture=JSON.parse(readFileSync(new URL("../lweb-spec-v1.json",import.meta.url),"utf8"));

const supported=!!globalThis.indexedDB&&!!globalThis.crypto?.subtle;
const tableHash=0xed5de7e1,dictCrc32=0x0cbef5b8;

test("browser host provisions a non-extractable Ed25519 identity and persists epoch/sequence state",{
  skip:!supported&&"Node runtime lacks IndexedDB or WebCrypto Ed25519 support"
},async()=>{
  await new Promise(resolve=>{
    const request=indexedDB.deleteDatabase("canoe-lweb-node-v1");
    request.onsuccess=request.onerror=request.onblocked=()=>resolve();
  });
  const provisioned=await provisionBrowserIdentity({
    gateway_id:4097,cartridges:[[tableHash,dictCrc32]],anchorIds:[0,1,2,3,4,5]
  });
  assert.equal(provisioned.descriptor.key_epoch,1);
  assert.equal(provisioned.descriptor.pubkey_ed25519.length,32);
  assert.match(provisioned.pinnedFingerprint,/^[0-9a-f]{64}$/);
  await assert.rejects(()=>provisionBrowserIdentity({
    gateway_id:4097,cartridges:[[tableHash,dictCrc32]],anchorIds:[0,1,2,3,4,5]
  }),e=>e.code==="ERR_IDENTITY_ALREADY_PROVISIONED");

  const host=await createBrowserNodeHost({
    pinnedFingerprint:provisioned.pinnedFingerprint,activeTableHash:tableHash,
    activeDictCrc32:dictCrc32,anchorIds:[0,1,2,3,4,5]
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
    activeDictCrc32:dictCrc32,anchorIds:[0,1,2,3,4,5],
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
    activeDictCrc32:dictCrc32,anchorIds:[0,1,2,3,4,5]
  });
  await assert.rejects(()=>wrongPin.identityProvider.initialize(),e=>e.code==="ERR_IDENTITY_PIN_MISMATCH");
  await wrongPin.close();
  await new Promise(resolve=>{
    const request=indexedDB.deleteDatabase("canoe-lweb-node-v1");
    request.onsuccess=request.onerror=request.onblocked=()=>resolve();
  });
});
