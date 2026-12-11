import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { packNodeRecords, packEdgeRecords, LWEB_SCENE_ABI_VERSION } from "../prototype/lweb-scene-abi-v1.js";
import { LWebGPUContext } from "../vendor/lweb-gpu-runtime.js";
import { VCFSceneGPU } from "../prototype/vcf-gpu-scene.js";

test("Canoe emits the LWeb scene ABI v1 node layout", () => {
  assert.equal(LWEB_SCENE_ABI_VERSION, 1);
  const bytes = packNodeRecords([{x:-0.5,y:0.25,size:0.1,integrity:1,kind:7,textureIndex:2}]);
  assert.equal(bytes.byteLength, 32);
  const v = new DataView(bytes.buffer);
  assert.equal(v.getFloat32(0,true), -0.5);
  assert.equal(v.getFloat32(4,true), 0.25);
  assert.equal(v.getFloat32(8,true), Math.fround(0.1));
  assert.equal(v.getUint32(12,true), 1);
  assert.equal(v.getUint32(16,true), 7);
  assert.equal(v.getUint32(20,true), 2);
  assert.equal(v.getUint32(24,true), 0);
  assert.equal(v.getUint32(28,true), 0);
});

test("Canoe emits the LWeb scene ABI v1 directed-edge layout", () => {
  const bytes = packEdgeRecords([{ax:-0.5,ay:0.25,bx:0.75,by:-0.25,direction:"reverse",kind:9}]);
  assert.equal(bytes.byteLength, 32);
  const v = new DataView(bytes.buffer);
  assert.deepEqual([0,4,8,12].map(o=>v.getFloat32(o,true)),[-0.5,0.25,0.75,-0.25]);
  assert.equal(v.getUint32(16,true),1);
  assert.equal(v.getUint32(20,true),9);
  assert.equal(v.getUint32(24,true),0);
  assert.equal(v.getUint32(28,true),0);
});

test("scene ABI packers reject invalid trust and texture values", () => {
  assert.throws(()=>packNodeRecords([{x:0,y:0,integrity:3}]),/integrity/);
  assert.throws(()=>packNodeRecords([{x:0,y:0,textureIndex:64}]),/texture layer/);
  assert.throws(()=>packNodeRecords([{x:1.1,y:0}]),/normalized/);
  assert.throws(()=>packEdgeRecords([{ax:0,ay:0,bx:0,by:0}]),/distinct/);
});

test("pinned LWeb runtime enforces memory budget and releases tracked resources", () => {
  const runtime = new LWebGPUContext({maxBytes:16});
  runtime.state = "ready";
  runtime.device = {features:new Set(),createBuffer:({size})=>({size,destroy(){this.destroyed=true;}})};
  const resource = runtime.createBuffer({id:"test-buffer",size:16,usage:0});
  assert.equal(runtime.report().allocatedBytes,16);
  assert.throws(()=>runtime.createBuffer({id:"over-budget",size:4,usage:0}),/memory cap/);
  assert.equal(runtime.destroyResource("test-buffer"),true);
  assert.equal(resource.destroyed,true);
  assert.equal(runtime.report().allocatedBytes,0);
});

test("LWeb runtime keeps protocol adapter validation on the CPU", () => {
  const runtime = new LWebGPUContext();
  const key = runtime.registerProtocolAdapter({
    id:"vcf-test",version:1,decode:x=>x,
    validate:x=>x instanceof Uint8Array && x.length===13 ? x : false,
    pack:x=>x.slice()
  });
  assert.equal(runtime.decodeAndPack(key,new Uint8Array(13)).length,13);
  assert.throws(()=>runtime.decodeAndPack(key,new Uint8Array(12)),/rejected/);
});

test("VCF scene exposes the shared ABI version before GPU initialization", () => {
  const scene = new VCFSceneGPU({canvas:{}});
  assert.equal(scene.sceneAbiVersion, 1);
  assert.equal(scene.report().state, "uninitialized");
  assert.equal(scene.report().nodeCount, 0);
  assert.equal(scene.report().edgeCount, 0);
  scene.destroy();
});

test("scene ABI rejects unknown edge direction values", () => {
  assert.throws(()=>packEdgeRecords([{ax:0,ay:0,bx:0.5,by:0,direction:"sideways"}]),/edge direction/);
});

test("vendored LWeb runtime pin matches the current upstream integration baseline", async () => {
  const vendor = await readFile(new URL("../vendor/lweb-gpu-runtime.js", import.meta.url), "utf8");
  const pin = await readFile(new URL("../docs/LWEB-GPU-RUNTIME-PIN.md", import.meta.url), "utf8");
  assert.ok(vendor.includes("c61d725f525eb58ea5d13a9222907ea56a0f01c2"));
  assert.ok(pin.includes("c61d725f525eb58ea5d13a9222907ea56a0f01c2"));
});
