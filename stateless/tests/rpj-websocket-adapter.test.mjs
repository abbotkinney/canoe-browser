import test from "node:test";
import assert from "node:assert/strict";
import { RPJWebSocketAdapter, CanoeMeshLifecycle } from "../rpj-websocket-adapter.js";
import { AdapterHub } from "../node-runtime.js";

class MockWebSocket {
  static instances = [];
  constructor(url) { this.url=url; this.readyState=0; this.listeners={}; this.sent=[]; MockWebSocket.instances.push(this); }
  addEventListener(name,fn) { (this.listeners[name] ||= []).push(fn); }
  emit(name,event={}) { for(const fn of this.listeners[name]||[]) fn(event); }
  open() { this.readyState=1; this.emit("open"); }
  send(value) { this.sent.push(value); }
  close(code=1000) { this.readyState=3; this.emit("close",{code}); }
  message(value) { this.emit("message",{data:JSON.stringify(value)}); }
}

test("RPJ adapter subscribes with a short-lived host token and yields original frame bytes",async()=>{
  MockWebSocket.instances=[];
  const states=[];
  const adapter=new RPJWebSocketAdapter({
    url:"wss://mesh.example/v1/stream",
    tokenProvider:async()=>"t".repeat(32),
    WebSocketImpl:MockWebSocket,
    onStatus:s=>states.push(s.state)
  });
  const iterator=adapter.receive()[Symbol.asyncIterator]();
  const nextItem=iterator.next();
  await new Promise(resolve=>setImmediate(resolve));
  const socket=MockWebSocket.instances[0];
  socket.open();
  assert.deepEqual(JSON.parse(socket.sent[0]),{op:"subscribe",token:"t".repeat(32)});
  socket.message({type:"rpj.subscribed",rpj:1,clients:1,anchor_crc32:"ed5de7e1"});
  socket.message({type:"rpj.frames",rpj:1,id:"a".repeat(64),status:"accepted",frames:["0102030405060708090a0b0c0d"],results:[]});
  const item=await nextItem;
  assert.equal(item.value.frame.length,13);
  assert.equal(item.value.frame[0],1);
  assert.equal(states.includes("subscribed"),true);
  await adapter.close();
});

test("RPJ adapter requires host signing for outbound and never stores a shared key",async()=>{
  MockWebSocket.instances=[];
  const adapter=new RPJWebSocketAdapter({
    url:"wss://mesh.example/v1/stream",tokenProvider:async()=>"r".repeat(32),
    signEnvelope:async(frame)=>({rpj:1,ts:1,n:7,f:[Buffer.from(frame).toString("base64")],sig:"host-signed"})
    ,WebSocketImpl:MockWebSocket
  });
  const opening=adapter.open();
  await new Promise(resolve=>setImmediate(resolve));
  const socket=MockWebSocket.instances[0];socket.open();
  await opening;
  const result=await adapter.send(new Uint8Array(13).fill(1));
  assert.ok(result.adapter_overhead_bytes>=0);
  assert.equal(JSON.parse(socket.sent[1]).sig,"host-signed");
  await adapter.close();
  const mismatched=new RPJWebSocketAdapter({
    url:"wss://mesh.example/v1/stream",tokenProvider:async()=>"r".repeat(32),
    signEnvelope:async()=>({rpj:1,ts:1,n:7,f:[Buffer.from(new Uint8Array(13).fill(2)).toString("base64")],sig:"host-signed"}),
    WebSocketImpl:MockWebSocket
  });
  const mismatchOpening=mismatched.open();
  await new Promise(resolve=>setImmediate(resolve));
  const mismatchSocket=MockWebSocket.instances.at(-1);mismatchSocket.open();await mismatchOpening;
  await assert.rejects(()=>mismatched.send(new Uint8Array(13).fill(1)),/frame-mismatched/);
  await mismatched.close();
  const receiveOnly=new RPJWebSocketAdapter({
    url:"wss://mesh.example/v1/stream",tokenProvider:async()=>"r".repeat(32),WebSocketImpl:MockWebSocket
  });
  await assert.rejects(()=>receiveOnly.send(new Uint8Array(13)),/signing is not provisioned/);
});

test("Canoe lifecycle initializes its node identity before starting AdapterHub",async()=>{
  const events=[];
  const nodeRuntime={initialize:async()=>({gateway_id:4097,key_epoch:3})};
  const adapter={
    adapter_id:"rpj-wss",max_frame_bytes:19,
    receive:async function*(){},
    send:async()=>({}),close:async()=>{events.push("adapter-closed")}
  };
  const hub=new AdapterHub();
  const lifecycle=new CanoeMeshLifecycle({
    nodeRuntime,adapterHub:hub,adapter,onStatus:s=>events.push(s.state)
  });
  const identity=await lifecycle.start(100);
  assert.equal(identity.gateway_id,4097);
  assert.deepEqual(events.slice(0,2),["identity-ready","running"]);
  assert.equal(hub.adapters.has("rpj-wss"),true);
  await lifecycle.stop();
  assert.equal(hub.adapters.size,0);
  assert.equal(events.at(-1),"stopped");
});
