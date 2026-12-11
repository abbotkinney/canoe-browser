/* VCF presentation-only WebGPU scene renderer.
 * Feed only CPU-resolved, policy-checked graph records; never raw wire bytes.
 */
import { LWebGPUContext } from "../vendor/lweb-gpu-runtime.js";
import { packNodeRecords, packEdgeRecords, LWEB_SCENE_ABI_VERSION } from "./lweb-scene-abi-v1.js";

const WGSL=`
struct Node { x:f32, y:f32, size:f32, integrity:u32, kind:u32, texture_index:u32, pad0:u32, pad1:u32 };
struct Edge { ax:f32, ay:f32, bx:f32, by:f32, direction:u32, pad0:u32, pad1:u32, pad2:u32 };
@group(0) @binding(0) var<storage,read> nodes:array<Node>;
@group(0) @binding(1) var<storage,read> edges:array<Edge>;
@group(0) @binding(2) var thumbs:texture_2d_array<f32>;
@group(0) @binding(3) var thumbSampler:sampler;
struct NodeOut { @builtin(position) p:vec4<f32>, @location(0) uv:vec2<f32>, @location(1) @interpolate(flat) integrity:u32, @location(2) @interpolate(flat) textureIndex:u32, @location(3) color:vec4<f32> };
struct EdgeOut { @builtin(position) p:vec4<f32>, @location(0) @interpolate(flat) direction:u32 };
@vertex fn node_vs(@builtin(vertex_index) v:u32,@builtin(instance_index) i:u32)->NodeOut{
 let n=nodes[i];let c=array<vec2<f32>,6>(vec2(-1.0,-1.0),vec2(1.0,-1.0),vec2(-1.0,1.0),vec2(-1.0,1.0),vec2(1.0,-1.0),vec2(1.0,1.0));
 var o:NodeOut;o.p=vec4(n.x+c[v].x*n.size,n.y+c[v].y*n.size,0.0,1.0);o.uv=c[v];o.integrity=n.integrity;o.textureIndex=n.texture_index;o.color=vec4(0.4,0.7,0.8,1.0);return o;
}
@fragment fn node_fs(i:NodeOut)->@location(0) vec4<f32>{
 var statusColor=vec4(0.55,0.65,0.68,1.0);
 if(i.integrity==1u){statusColor=vec4(0.25,0.92,0.65,1.0);}else if(i.integrity==2u){statusColor=vec4(1.0,0.28,0.32,1.0);}
 if(i.textureIndex>0u){
  let sample=textureSample(thumbs,thumbSampler,i.uv*0.5+vec2(0.5,0.5),i32(i.textureIndex));
  if(abs(i.uv.x)>0.84||abs(i.uv.y)>0.84){return statusColor;}
  return vec4(sample.rgb,sample.a);
 }
 if(dot(i.uv,i.uv)>1.0){discard;}return statusColor;
}
@vertex fn edge_vs(@builtin(vertex_index) v:u32,@builtin(instance_index) i:u32)->EdgeOut{
 let e=edges[i];let a=vec2(e.ax,e.ay);let b=vec2(e.bx,e.by);let d=normalize(b-a);let n=vec2(-d.y,d.x)*0.003;
 let p=array<vec2<f32>,6>(a+n,b+n,a-n,a-n,b+n,b-n);var o:EdgeOut;o.p=vec4(p[v],0.0,1.0);o.direction=e.direction;return o;
}
@fragment fn edge_fs(i:EdgeOut)->@location(0) vec4<f32>{
 if(i.direction==1u){return vec4(0.98,0.68,0.32,0.95);}return vec4(0.25,0.78,0.82,0.9);
}
`;
const MAX_NODES=100000,MAX_EDGES=200000,MAX_THUMBS=64;
export class VCFSceneGPU{
 constructor({canvas,onStatus=()=>{},runtime=null,maxGpuBytes=128*1024*1024}={}){this.canvas=canvas;this.onStatus=onStatus;this.runtime=runtime||new LWebGPUContext({maxBytes:maxGpuBytes,onStatus});this.ownsRuntime=!runtime;this.resourceIds=new Set();this.sceneRevision=0;this.bindRevision=0;this.device=null;this.nodes=[];this.edges=[];this.nodeBuffer=null;this.edgeBuffer=null;this.nodeBufferId=null;this.edgeBufferId=null;this.thumbnailLayers=new Set();this.sceneAbiVersion=LWEB_SCENE_ABI_VERSION;}
 own(id,create){const resource=create();this.resourceIds.add(id);return resource;}
 release(id){if(id&&this.resourceIds.delete(id))this.runtime.destroyResource(id);}
 async init(){
  const ready=await this.runtime.init();if(!ready)throw new Error("WebGPU unavailable; Canoe VCF CPU path remains usable.");
  this.device=this.runtime.device;
  const format=navigator.gpu.getPreferredCanvasFormat();this.context=this.canvas.getContext("webgpu");this.context.configure({device:this.device,format,alphaMode:"premultiplied"});
  const textureId="canoe-vcf-texture-array-v1";
  this.texture=this.own(textureId,()=>this.runtime.createTexture({id:textureId,width:128,height:128,layers:MAX_THUMBS,format:"rgba8unorm",bytesPerPixel:4,usage:GPUTextureUsage.TEXTURE_BINDING|GPUTextureUsage.COPY_DST}));
  const samplerId="canoe-vcf-sampler-v1";
  this.sampler=this.own(samplerId,()=>this.runtime.createSampler({id:samplerId,magFilter:"linear",minFilter:"linear"}));
  const shaderId="canoe-vcf-scene-shader-v1";
  const module=this.own(shaderId,()=>this.runtime.createShaderModule({id:shaderId,code:WGSL}));
  const compilation=await module.getCompilationInfo(),errors=compilation.messages.filter(m=>m.type==="error");
  if(errors.length)throw new Error("VCF scene WGSL compile failed: "+errors.map(e=>e.message).join("; "));
  const bindLayoutId="canoe-vcf-scene-bind-layout-v1";
  this.bindLayout=this.own(bindLayoutId,()=>this.runtime.createBindGroupLayout({id:bindLayoutId,entries:[
   {binding:0,visibility:GPUShaderStage.VERTEX,buffer:{type:"read-only-storage"}},
   {binding:1,visibility:GPUShaderStage.VERTEX,buffer:{type:"read-only-storage"}},
   {binding:2,visibility:GPUShaderStage.FRAGMENT,texture:{sampleType:"float",viewDimension:"2d-array"}},
   {binding:3,visibility:GPUShaderStage.FRAGMENT,sampler:{type:"filtering"}}
  ]}));
  const layoutId="canoe-vcf-scene-pipeline-layout-v1";
  const layout=this.own(layoutId,()=>this.runtime.createPipelineLayout({id:layoutId,bindGroupLayouts:[this.bindLayout]}));
  const blend={color:{srcFactor:"src-alpha",dstFactor:"one-minus-src-alpha",operation:"add"},alpha:{srcFactor:"one",dstFactor:"one-minus-src-alpha",operation:"add"}};
  this.nodePipeline=this.own("canoe-vcf-node-pipeline-v1",()=>this.runtime.createRenderPipeline({id:"canoe-vcf-node-pipeline-v1",layout,vertex:{module,entryPoint:"node_vs"},fragment:{module,entryPoint:"node_fs",targets:[{format,blend}]},primitive:{topology:"triangle-list"}}));
  this.edgePipeline=this.own("canoe-vcf-edge-pipeline-v1",()=>this.runtime.createRenderPipeline({id:"canoe-vcf-edge-pipeline-v1",layout,vertex:{module,entryPoint:"edge_vs"},fragment:{module,entryPoint:"edge_fs",targets:[{format,blend}]},primitive:{topology:"triangle-list"}}));
  this.nodeBufferId="canoe-vcf-node-buffer-empty";
  this.edgeBufferId="canoe-vcf-edge-buffer-empty";
  this.nodeBuffer=this.own(this.nodeBufferId,()=>this.runtime.createBuffer({id:this.nodeBufferId,size:32,usage:GPUBufferUsage.STORAGE|GPUBufferUsage.COPY_DST}));
  this.edgeBuffer=this.own(this.edgeBufferId,()=>this.runtime.createBuffer({id:this.edgeBufferId,size:32,usage:GPUBufferUsage.STORAGE|GPUBufferUsage.COPY_DST}));
  this.view=this.texture.createView({dimension:"2d-array",arrayLayerCount:MAX_THUMBS});
  this.onStatus("VCF GPU scene ready.");return this;
 }
 setScene({nodes=[],edges=[]}){
  if(!this.device)throw new Error("Call init() before setScene().");
  if(nodes.length>MAX_NODES||edges.length>MAX_EDGES)throw new RangeError("VCF scene exceeds configured limits");
  const nodeBytes=packNodeRecords(nodes),edgeBytes=packEdgeRecords(edges),revision=++this.sceneRevision;
  const nextNodeId="canoe-vcf-node-buffer-"+revision,nextEdgeId="canoe-vcf-edge-buffer-"+revision;
  const nextNode=this.own(nextNodeId,()=>this.runtime.createBuffer({id:nextNodeId,size:nodeBytes.byteLength,usage:GPUBufferUsage.STORAGE|GPUBufferUsage.COPY_DST}));
  const nextEdge=this.own(nextEdgeId,()=>this.runtime.createBuffer({id:nextEdgeId,size:edgeBytes.byteLength,usage:GPUBufferUsage.STORAGE|GPUBufferUsage.COPY_DST}));
  this.runtime.queue.writeBuffer(nextNode,0,nodeBytes);this.runtime.queue.writeBuffer(nextEdge,0,edgeBytes);
  const oldNodeId=this.nodeBufferId,oldEdgeId=this.edgeBufferId;
  this.nodeBuffer=nextNode;this.edgeBuffer=nextEdge;this.nodeBufferId=nextNodeId;this.edgeBufferId=nextEdgeId;
  this.nodes=nodes;this.edges=edges;
  this.device.queue.onSubmittedWorkDone().then(()=>{this.release(oldNodeId);this.release(oldEdgeId);}).catch(()=>{this.release(oldNodeId);this.release(oldEdgeId);});
  this.render();
 }
 async uploadThumbnail(layer,imageBitmap){
  if(!Number.isInteger(layer)||layer<1||layer>=MAX_THUMBS)throw new RangeError("thumbnail layer must be 1..63");
  const c=document.createElement("canvas");c.width=128;c.height=128;const ctx=c.getContext("2d");ctx.fillStyle="#15252c";ctx.fillRect(0,0,128,128);
  const scale=Math.max(128/imageBitmap.width,128/imageBitmap.height),w=imageBitmap.width*scale,h=imageBitmap.height*scale;ctx.drawImage(imageBitmap,(128-w)/2,(128-h)/2,w,h);
  this.runtime.queue.copyExternalImageToTexture({source:c},{texture:this.texture,origin:{x:0,y:0,z:layer}},{width:128,height:128});this.thumbnailLayers.add(layer);
 }
 render(){
  if(!this.device||!this.context)return;
  const bindId="canoe-vcf-scene-bind-"+(++this.bindRevision);
  const bind=this.own(bindId,()=>this.runtime.createBindGroup({id:bindId,layout:this.bindLayout,entries:[
   {binding:0,resource:{buffer:this.nodeBuffer}},{binding:1,resource:{buffer:this.edgeBuffer}},
   {binding:2,resource:this.view},{binding:3,resource:this.sampler}
  ]}));
  const enc=this.runtime.createCommandEncoder(),pass=enc.beginRenderPass({colorAttachments:[{view:this.context.getCurrentTexture().createView(),clearValue:{r:0.035,g:0.065,b:0.08,a:1},loadOp:"clear",storeOp:"store"}]});
  if(this.edges.length){pass.setPipeline(this.edgePipeline);pass.setBindGroup(0,bind);pass.draw(6,this.edges.length);}
  if(this.nodes.length){pass.setPipeline(this.nodePipeline);pass.setBindGroup(0,bind);pass.draw(6,this.nodes.length);}
  pass.end();this.runtime.submit(enc);
  this.device.queue.onSubmittedWorkDone().then(()=>this.release(bindId)).catch(()=>this.release(bindId));
 }
 report(){return {...this.runtime.report(),sceneAbiVersion:this.sceneAbiVersion,nodeCount:this.nodes.length,edgeCount:this.edges.length,thumbnailLayers:[...this.thumbnailLayers]};}
 destroy(){for(const id of [...this.resourceIds])this.release(id);if(this.ownsRuntime)this.runtime.destroy();this.nodeBuffer=null;this.edgeBuffer=null;this.device=null;}
}
