import test from "node:test";
import assert from "node:assert/strict";
import {createRttPingSdrClient} from "../rtt-ping-sdr-client.js";

const id="0123456789abcdef0123456789abcdef";
const session={id,state:"created",created_at:1797240000,duration_s:0.5,sample_rate_hz:250000,center_frequency_hz:903900000,format:"rtl_tcp-cu8",max_bytes:250000};
const raw=Uint8Array.from([128,129,130,131]);

test("capture preserves CU8 bytes and stops the bounded receive session",async()=>{
  const calls=[];
  const client=createRttPingSdrClient({
    deviceToken:"cb1-device-token",
    fetchImpl:async(url,options={})=>{
      calls.push({url,options});
      if(url.endsWith("/api/sdr/iq/sessions")&&options.method==="POST")return new Response(JSON.stringify(session),{status:200,headers:{"Content-Type":"application/json"}});
      if(url.endsWith("/stream"))return new Response(raw,{status:200,headers:{"x-iq-format":"rtl_tcp-cu8","x-iq-sample-rate":"250000","x-iq-center-frequency-hz":"903900000"}});
      if(url.endsWith(id)&&options.method==="DELETE")return new Response(JSON.stringify({state:"stopped"}),{status:200});
      throw new Error("unexpected request "+url);
    }
  });
  const capture=await client.captureIq(0.5,{siteId:"roof"});
  assert.deepEqual(capture.raw_iq,raw);
  assert.equal(capture.native_format,"rtl_tcp-cu8");
  assert.equal(capture.native_parameters.site_id,"roof");
  assert.equal(capture.provenance.kind,"captured");
  assert.ok(calls.some(c=>c.url.endsWith(id)&&c.options.method==="DELETE"));
  client.close();
});

test("bounds session duration and requires a device token",async()=>{
  assert.throws(()=>createRttPingSdrClient(),{code:"ERR_DEVICE_TOKEN_REQUIRED"});
  const client=createRttPingSdrClient({deviceToken:"token",fetchImpl:async()=>new Response("{}")});
  await assert.rejects(()=>client.createIqSession(31),{code:"ERR_IQ_DURATION"});
  client.close();
});

test("rejects a stream whose metadata disagrees with the session",async()=>{
  const client=createRttPingSdrClient({
    deviceToken:"token",
    fetchImpl:async(url,options={})=>{
      if(url.endsWith("/api/sdr/iq/sessions")&&options.method==="POST")return new Response(JSON.stringify(session),{status:200});
      if(url.endsWith("/stream"))return new Response(raw,{status:200,headers:{"x-iq-format":"rtl_tcp-cu8","x-iq-sample-rate":"123","x-iq-center-frequency-hz":"903900000"}});
      return new Response(JSON.stringify({state:"stopped"}),{status:200});
    }
  });
  await assert.rejects(()=>client.captureIq(0.5),{code:"ERR_IQ_METADATA_MISMATCH"});
  client.close();
});
