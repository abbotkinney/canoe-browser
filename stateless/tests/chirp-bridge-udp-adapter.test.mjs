import test from "node:test";
import assert from "node:assert/strict";
import {createChirpBridgeUdpAdapter} from "../chirp-bridge-udp-adapter.js";

const frame=Uint8Array.from([1,2,7,1,42,0,0,0,0,0,0,0,1]);

test("send posts the exact binary frame to the authenticated Bridge API",async()=>{
  let request;
  const adapter=createChirpBridgeUdpAdapter({
    deviceToken:"cb1-test-token",
    fetchImpl:async(url,options)=>{
      request={url,options};
      return new Response(null,{status:202});
    }
  });
  const accounting=await adapter.send(frame);
  assert.equal(request.url,"/api/udp/send");
  assert.equal(request.options.method,"POST");
  assert.equal(request.options.headers.Authorization,"Bearer cb1-test-token");
  assert.equal(request.options.headers["Content-Type"],"application/octet-stream");
  assert.deepEqual(new Uint8Array(request.options.body),frame);
  assert.equal(accounting.adapter_overhead_bytes,0);
  await adapter.close();
});

test("receive yields exact 13-byte binary frames and peer metadata",async()=>{
  let calls=0;
  const adapter=createChirpBridgeUdpAdapter({
    deviceToken:"cb1-test-token",
    fetchImpl:async()=>{
      calls++;
      return new Response(frame,{status:200,headers:{"x-udp-peer":"127.0.0.1:8767"}});
    }
  });
  const iterator=adapter.receive();
  const item=await iterator.next();
  assert.equal(item.done,false);
  assert.deepEqual(item.value.frame,frame);
  assert.equal(item.value.udp_peer,"127.0.0.1:8767");
  await iterator.return();
  await adapter.close();
  assert.equal(calls,1);
});

test("rejects missing credentials and unsupported frame lengths",async()=>{
  assert.throws(()=>createChirpBridgeUdpAdapter(),{code:"ERR_DEVICE_TOKEN_REQUIRED"});
  const adapter=createChirpBridgeUdpAdapter({deviceToken:"token",fetchImpl:async()=>new Response(null,{status:202})});
  await assert.rejects(()=>adapter.send(new Uint8Array(12)),{code:"ERR_FRAME_LENGTH"});
  await adapter.close();
});
