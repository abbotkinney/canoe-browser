/* VCF presentation-only WebGPU scene renderer.
 * Feed only CPU-resolved, policy-checked graph records; never raw wire bytes.
 */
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
 constructor({canvas,onStatus=()=>{}}){this.canvas=canvas;this.onStatus=onStatus;this.device=null;this.nodes=[];this.edges=[];this.nodeBuffer=null;this.edgeBuffer=null;this.thumbnailLayers=new Set();}
 async init(){
  if(!navigator.gpu)throw new Error("WebGPU unavailable");
  const adapter=await navigator.gpu.requestAdapter();if(!adapter)throw new Error("No WebGPU adapter");
  this.device=await adapter.requestDevice();this.device.lost.then(i=>this.onStatus("GPU device lost: "+i.message));
  const format=navigator.gpu.getPreferredCanvasFormat();this.context=this.canvas.getContext("webgpu");this.context.configure({device:this.device,format,alphaMode:"premultiplied"});
  this.texture=this.device.createTexture({size:{width:128,height:128,depthOrArrayLayers:MAX_THUMBS},dimension:"2d",format:"rgba8unorm",usage:GPUTextureUsage.TEXTURE_BINDING|GPUTextureUsage.COPY_DST});
  this.sampler=this.device.createSampler({magFilter:"linear",minFilter:"linear"});
  const module=this.device.createShaderModule({code:WGSL});
  const compilation=await module.getCompilationInfo(),errors=compilation.messages.filter(m=>m.type==="error");
  if(errors.length)throw new Error("VCF scene WGSL compile failed: "+errors.map(e=>e.message).join("; "));
  this.bindLayout=this.device.createBindGroupLayout({entries:[
   {binding:0,visibility:GPUShaderStage.VERTEX,buffer:{type:"read-only-storage"}},
   {binding:1,visibility:GPUShaderStage.VERTEX,buffer:{type:"read-only-storage"}},
   {binding:2,visibility:GPUShaderStage.FRAGMENT,texture:{sampleType:"float",viewDimension:"2d-array"}},
   {binding:3,visibility:GPUShaderStage.FRAGMENT,sampler:{type:"filtering"}}
  ]});
  const layout=this.device.createPipelineLayout({bindGroupLayouts:[this.bindLayout]});
  const blend={color:{srcFactor:"src-alpha",dstFactor:"one-minus-src-alpha",operation:"add"},alpha:{srcFactor:"one",dstFactor:"one-minus-src-alpha",operation:"add"}};
  this.nodePipeline=this.device.createRenderPipeline({layout,vertex:{module,entryPoint:"node_vs"},fragment:{module,entryPoint:"node_fs",targets:[{format,blend}]},primitive:{topology:"triangle-list"}});
  this.edgePipeline=this.device.createRenderPipeline({layout,vertex:{module,entryPoint:"edge_vs"},fragment:{module,entryPoint:"edge_fs",targets:[{format,blend}]},primitive:{topology:"triangle-list"}});
  this.nodeBuffer=this.device.createBuffer({size:16,usage:GPUBufferUsage.STORAGE|GPUBufferUsage.COPY_DST});
  this.edgeBuffer=this.device.createBuffer({size:16,usage:GPUBufferUsage.STORAGE|GPUBufferUsage.COPY_DST});
  this.view=this.texture.createView({dimension:"2d-array",arrayLayerCount:MAX_THUMBS});
  this.onStatus("VCF GPU scene ready.");return this;
 }
 setScene({nodes=[],edges=[]}){
  if(nodes.length>MAX_NODES||edges.length>MAX_EDGES)throw new RangeError("VCF scene exceeds configured limits");
  const nb=new ArrayBuffer(Math.max(16,nodes.length*32)),nv=new DataView(nb);
  nodes.forEach((n,i)=>{if(!Number.isFinite(n.x)||!Number.isFinite(n.y)||Math.abs(n.x)>1||Math.abs(n.y)>1)throw new RangeError("node coordinates must be normalized to [-1,1]");if(![0,1,2].includes(n.integrity??0))throw new RangeError("integrity must be 0 unknown, 1 verified, or 2 failed");if(!Number.isInteger(n.textureIndex??0)||(n.textureIndex??0)<0||(n.textureIndex??0)>=MAX_THUMBS)throw new RangeError("textureIndex must be 0..63");if(!Number.isFinite(n.size??0.035)||(n.size??0.035)<=0||(n.size??0.035)>0.25)throw new RangeError("node size must be in (0,0.25]");const o=i*32;nv.setFloat32(o,n.x,true);nv.setFloat32(o+4,n.y,true);nv.setFloat32(o+8,n.size??0.035,true);nv.setUint32(o+12,n.integrity??0,true);nv.setUint32(o+16,n.kind??0,true);nv.setUint32(o+20,n.textureIndex??0,true);});
  const eb=new ArrayBuffer(Math.max(16,edges.length*32)),ev=new DataView(eb);
  edges.forEach((e,i)=>{const vals=[e.ax,e.ay,e.bx,e.by];if(!vals.every(Number.isFinite)||vals.some(v=>Math.abs(v)>1)||Math.hypot(e.bx-e.ax,e.by-e.ay)<0.0001)throw new RangeError("edge endpoints must be distinct normalized coordinates");const o=i*32;vals.forEach((v,j)=>ev.setFloat32(o+j*4,v,true));ev.setUint32(o+16,e.direction==="reverse"?1:0,true);});
  const oldNodes=this.nodeBuffer,oldEdges=this.edgeBuffer;
  this.nodeBuffer=this.device.createBuffer({size:nb.byteLength,usage:GPUBufferUsage.STORAGE|GPUBufferUsage.COPY_DST});this.edgeBuffer=this.device.createBuffer({size:eb.byteLength,usage:GPUBufferUsage.STORAGE|GPUBufferUsage.COPY_DST});
  this.device.queue.writeBuffer(this.nodeBuffer,0,nb);this.device.queue.writeBuffer(this.edgeBuffer,0,eb);this.nodes=nodes;this.edges=edges;
  this.device.queue.onSubmittedWorkDone().then(()=>{oldNodes?.destroy();oldEdges?.destroy();}).catch(()=>{oldNodes?.destroy();oldEdges?.destroy();});this.render();
 }
 async uploadThumbnail(layer,imageBitmap){
  if(!Number.isInteger(layer)||layer<1||layer>=MAX_THUMBS)throw new RangeError("thumbnail layer must be 1..63");
  const c=document.createElement("canvas");c.width=128;c.height=128;const ctx=c.getContext("2d");ctx.fillStyle="#15252c";ctx.fillRect(0,0,128,128);
  const scale=Math.max(128/imageBitmap.width,128/imageBitmap.height),w=imageBitmap.width*scale,h=imageBitmap.height*scale;ctx.drawImage(imageBitmap,(128-w)/2,(128-h)/2,w,h);
  this.device.queue.copyExternalImageToTexture({source:c},{texture:this.texture,origin:{x:0,y:0,z:layer}},{width:128,height:128});this.thumbnailLayers.add(layer);
 }
 render(){
  if(!this.device||!this.context)return;
  const bind=this.device.createBindGroup({layout:this.bindLayout,entries:[
   {binding:0,resource:{buffer:this.nodeBuffer}},{binding:1,resource:{buffer:this.edgeBuffer}},
   {binding:2,resource:this.view},{binding:3,resource:this.sampler}
  ]});
  const enc=this.device.createCommandEncoder(),pass=enc.beginRenderPass({colorAttachments:[{view:this.context.getCurrentTexture().createView(),clearValue:{r:0.035,g:0.065,b:0.08,a:1},loadOp:"clear",storeOp:"store"}]});
  if(this.edges.length){pass.setPipeline(this.edgePipeline);pass.setBindGroup(0,bind);pass.draw(6,this.edges.length);}
  if(this.nodes.length){pass.setPipeline(this.nodePipeline);pass.setBindGroup(0,bind);pass.draw(6,this.nodes.length);}
  pass.end();this.device.queue.submit([enc.finish()]);
 }
 destroy(){this.nodeBuffer?.destroy();this.edgeBuffer?.destroy();this.texture?.destroy();this.device?.destroy();this.device=null;}
}
