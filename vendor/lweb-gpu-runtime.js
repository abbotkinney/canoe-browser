/* Pinned compatibility snapshot of LWebGPUContext.
 * Upstream: abbotkinney/lweb, feat/webgpu-receiver-acceleration @ c61d725f525eb58ea5d13a9222907ea56a0f01c2
 * Keep this API aligned with LWeb; see docs/LWEB-GPU-RUNTIME-PIN.md before updating.
 */
const TEXTURE_BPP=Object.freeze({
 "r8unorm":1,"r8snorm":1,"r8uint":1,"r8sint":1,
 "rg8unorm":2,"rg8snorm":2,"rg8uint":2,"rg8sint":2,
 "rgba8unorm":4,"rgba8unorm-srgb":4,"bgra8unorm":4,"bgra8unorm-srgb":4,
 "r16float":2,"rg16float":4,"rgba16float":8,
 "r32float":4,"rg32float":8,"rgba32float":16
});
export function estimateTextureBytes({width,height,layers=1,format="rgba8unorm",bytesPerPixel=null}){
 if(![width,height,layers].every(Number.isInteger)||width<1||height<1||layers<1)throw new RangeError("invalid texture dimensions");
 const bpp=bytesPerPixel??TEXTURE_BPP[format];
 if(!Number.isInteger(bpp)||bpp<1||bpp>16)throw new RangeError("unknown texture format; provide an explicit bytesPerPixel estimate");
 const total=width*height*layers*bpp;
 if(!Number.isSafeInteger(total))throw new RangeError("texture allocation estimate exceeds safe integer range");
 return total;
}
export class LWebGPUContext{
 constructor({maxBytes=128*1024*1024,onStatus=()=>{}}={}){this.maxBytes=maxBytes;this.onStatus=onStatus;this.state="uninitialized";this.adapter=null;this.device=null;this.queue=null;this.resources=new Map();this.protocolAdapters=new Map();this.allocatedBytes=0;}
 registerProtocolAdapter(adapter){
  if(!adapter||typeof adapter.id!=="string"||!adapter.id||!Number.isInteger(adapter.version)||adapter.version<1)throw new TypeError("adapter requires a stable id and positive version");
  for(const method of ["decode","validate","pack"])if(typeof adapter[method]!=="function")throw new TypeError("protocol adapter requires "+method+"()");
  const key=adapter.id+"@"+adapter.version;if(this.protocolAdapters.has(key))throw new Error("Protocol adapter already registered: "+key);
  this.protocolAdapters.set(key,Object.freeze({...adapter}));return key;
 }
 decodeAndPack(adapterKey,frameOrRecords){
  const a=this.protocolAdapters.get(adapterKey);if(!a)throw new Error("Unknown protocol adapter: "+adapterKey);
  const decoded=a.decode(frameOrRecords);const checked=a.validate(decoded);if(checked===false||checked==null)throw new Error("Protocol CPU validation rejected input");
  const packed=a.pack(checked);if(!(packed instanceof Uint8Array))throw new TypeError("adapter pack() must return Uint8Array");
  return packed;
 }
 async init(){
  if(!navigator.gpu){this.state="cpu-only";this.onStatus("WebGPU unavailable; CPU adapters remain usable.");return false;}
  this.adapter=await navigator.gpu.requestAdapter();if(!this.adapter){this.state="cpu-only";this.onStatus("No GPU adapter; CPU adapters remain usable.");return false;}
  const requiredFeatures=this.adapter.features.has("timestamp-query")?["timestamp-query"]:[];
  this.device=await this.adapter.requestDevice({requiredFeatures});this.queue=this.device.queue;this.state="ready";
  this.device.lost.then(info=>{this.state="lost";this.onStatus("GPU device lost: "+info.message);});
  this.onStatus("LWeb GPU device ready.");return true;
 }
 requireDevice(){if(!this.device||this.state!=="ready")throw new Error("LWeb GPU device is not ready; use the CPU path.");}
 assertIdAvailable(id){if(typeof id!=="string"||!id)throw new TypeError("resource id required");if(this.resources.has(id))throw new Error("GPU resource id already exists: "+id);}
 ensureBudget(sizeBytes){if(!Number.isFinite(sizeBytes)||sizeBytes<0||this.allocatedBytes+sizeBytes>this.maxBytes)throw new RangeError("LWeb GPU resource memory cap exceeded");}
 track(id,kind,resource,sizeBytes=0){
  this.assertIdAvailable(id);
  this.ensureBudget(sizeBytes);
  this.resources.set(id,{kind,resource,sizeBytes});this.allocatedBytes+=sizeBytes;return resource;
 }
 createBuffer({id,size,usage,mappedAtCreation=false}){
  this.requireDevice();this.assertIdAvailable(id);if(!Number.isInteger(size)||size<4||size%4)throw new RangeError("GPU buffer size must be a positive multiple of four");
  this.ensureBudget(size);
  return this.track(id,"buffer",this.device.createBuffer({size,usage,mappedAtCreation}),size);
 }
 async uploadVerifiedBytes({id,bytes,sha256,usage=GPUBufferUsage.STORAGE|GPUBufferUsage.COPY_DST}){
  this.requireDevice();const data=bytes instanceof Uint8Array?bytes:new Uint8Array(bytes);
  if(!/^[0-9a-f]{64}$/i.test(sha256||""))throw new Error("Trusted SHA-256 digest required before GPU upload");
  const digest=new Uint8Array(await crypto.subtle.digest("SHA-256",data)),hex=[...digest].map(x=>x.toString(16).padStart(2,"0")).join("");
  if(hex.toLowerCase()!==sha256.toLowerCase())throw new Error("SHA-256 mismatch; GPU upload refused");
  const padded=new Uint8Array(Math.max(4,Math.ceil(data.byteLength/4)*4));padded.set(data);
  const buffer=this.createBuffer({id,size:padded.byteLength,usage});this.queue.writeBuffer(buffer,0,padded);
  return{buffer,sha256:hex,byteLength:data.byteLength,verified:true};
 }
 createTexture({id,width,height,layers=1,format="rgba8unorm",bytesPerPixel=null,usage}){
  this.requireDevice();this.assertIdAvailable(id);const estimate=estimateTextureBytes({width,height,layers,format,bytesPerPixel});this.ensureBudget(estimate);
  return this.track(id,"texture",this.device.createTexture({size:{width,height,depthOrArrayLayers:layers},dimension:"2d",format,usage}),estimate);
 }
 createSampler({id,...descriptor}){this.requireDevice();this.assertIdAvailable(id);return this.track(id,"sampler",this.device.createSampler(descriptor),0);}
 createShaderModule({id,code}){this.requireDevice();this.assertIdAvailable(id);return this.track(id,"shader",this.device.createShaderModule({code}),0);}
 createBindGroupLayout({id,entries}){this.requireDevice();this.assertIdAvailable(id);return this.track(id,"bind-group-layout",this.device.createBindGroupLayout({entries}),0);}
 createPipelineLayout({id,bindGroupLayouts}){this.requireDevice();this.assertIdAvailable(id);return this.track(id,"pipeline-layout",this.device.createPipelineLayout({bindGroupLayouts}),0);}
 createBindGroup({id,layout,entries}){this.requireDevice();this.assertIdAvailable(id);return this.track(id,"bind-group",this.device.createBindGroup({layout,entries}),0);}
 createComputePipeline({id,layout,compute}){this.requireDevice();this.assertIdAvailable(id);return this.track(id,"compute-pipeline",this.device.createComputePipeline({layout,compute}),0);}
 createRenderPipeline({id,layout,vertex,fragment,primitive}){this.requireDevice();this.assertIdAvailable(id);return this.track(id,"render-pipeline",this.device.createRenderPipeline({layout,vertex,fragment,primitive}),0);}
 createQuerySet({id,type="timestamp",count=2}){this.requireDevice();this.assertIdAvailable(id);if(type==="timestamp"&&!this.device.features.has("timestamp-query"))throw new Error("timestamp-query is not supported by this GPU adapter");return this.track(id,"query-set",this.device.createQuerySet({type,count}),0);}
 createCommandEncoder(descriptor={}){this.requireDevice();return this.device.createCommandEncoder(descriptor);}
 submit(encoder){this.requireDevice();this.queue.submit([encoder.finish()]);}
 destroyResource(id){const entry=this.resources.get(id);if(!entry)return false;entry.resource.destroy?.();this.allocatedBytes-=entry.sizeBytes;this.resources.delete(id);return true;}
 async reinitialize(){
  const previousDevice=this.device;
  for(const id of [...this.resources.keys()])this.destroyResource(id);
  previousDevice?.destroy();
  this.device=null;this.queue=null;this.adapter=null;this.state="uninitialized";
  return this.init();
 }
 report(){const counts={};for(const r of this.resources.values())counts[r.kind]=(counts[r.kind]||0)+1;return{state:this.state,features:this.device?[...this.device.features]:[],registeredProtocolAdapters:[...this.protocolAdapters.keys()],resourceCounts:counts,allocatedBytes:this.allocatedBytes,memoryCapBytes:this.maxBytes};}
 destroy(){for(const id of [...this.resources.keys()])this.destroyResource(id);this.device?.destroy();this.device=null;this.queue=null;this.state="destroyed";}
}
