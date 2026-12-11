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
const NODE_BYTES=32,EDGE_BYTES=32;
const nextCapacity=(required,current,limit)=>{if(required>limit)throw new RangeError("requested storage exceeds GPU binding limit");let size=Math.max(16,current||16);while(size<required){const n=Math.min(limit,size*2);if(n<=size)break;size=n;}if(size<required)throw new RangeError("GPU storage allocation failed");return size;};
class VCFSceneCanvasFallback{
 constructor(canvas,onStatus){this.canvas=canvas;this.onStatus=onStatus;this.nodes=[];this.edges=[];this.thumbnails=new Map();this.isFallback=true;this.maxNodes=10000;this.maxEdges=20000;}
 async init(){this.context=this.canvas.getContext("2d");if(!this.context)throw new Error("Neither WebGPU nor Canvas 2D is available.");this.onStatus("WebGPU unavailable · Canvas 2D fallback active (CPU rendering; 10K nodes / 20K edges max).");return this;}
 setScene({nodes=[],edges=[]}){if(nodes.length>this.maxNodes||edges.length>this.maxEdges)throw new RangeError("Canvas fallback limit: 10,000 nodes and 20,000 edges.");for(const n of nodes){if(!Number.isFinite(n.x)||!Number.isFinite(n.y)||Math.abs(n.x)>1||Math.abs(n.y)>1)throw new RangeError("invalid normalized node coordinates");if(![0,1,2].includes(n.integrity??0))throw new RangeError("invalid integrity state");}for(const e of edges){const v=[e.ax,e.ay,e.bx,e.by];if(!v.every(Number.isFinite)||v.some(x=>Math.abs(x)>1)||Math.hypot(e.bx-e.ax,e.by-e.ay)<.0001)throw new RangeError("invalid edge endpoints");}this.nodes=nodes;this.edges=edges;this.render();}
 async uploadThumbnail(layer,image){this.thumbnails.set(layer,image);this.render();}
 render(){if(!this.context)return;const c=this.canvas,w=c.width,h=c.height,ctx=this.context;ctx.clearRect(0,0,w,h);ctx.fillStyle="#08131b";ctx.fillRect(0,0,w,h);const px=x=>(x+1)*w/2,py=y=>(1-y)*h/2;ctx.lineWidth=1.5;for(const e of this.edges){ctx.strokeStyle=e.direction==="reverse"?"rgba(249,173,82,.9)":"rgba(67,199,209,.85)";ctx.beginPath();ctx.moveTo(px(e.ax),py(e.ay));ctx.lineTo(px(e.bx),py(e.by));ctx.stroke();}for(const n of this.nodes){const x=px(n.x),y=py(n.y),r=Math.max(2,(n.size??.035)*Math.min(w,h)/2),thumb=this.thumbnails.get(n.textureIndex);if(thumb)ctx.drawImage(thumb,x-r,y-r,r*2,r*2);else{ctx.fillStyle=n.integrity===1?"#40e8a9":n.integrity===2?"#ff4757":"#8ca6ad";ctx.beginPath();ctx.arc(x,y,r,0,Math.PI*2);ctx.fill();}}}
 destroy(){this.nodes=[];this.edges=[];this.thumbnails.clear();this.context=null;}
}
export class VCFSceneGPU{
 constructor({canvas,onStatus=()=>{}}){this.canvas=canvas;this.onStatus=onStatus;this.device=null;this.nodes=[];this.edges=[];this.nodeBuffer=null;this.edgeBuffer=null;this.nodeCapacity=0;this.edgeCapacity=0;this.isFallback=false;}
 async init(){
  if(!navigator.gpu)return new VCFSceneCanvasFallback(this.canvas,this.onStatus).init();
  let adapter;try{adapter=await navigator.gpu.requestAdapter();}catch(e){this.onStatus("WebGPU adapter unavailable · using Canvas fallback.");return new VCFSceneCanvasFallback(this.canvas,this.onStatus).init();}
  if(!adapter)return new VCFSceneCanvasFallback(this.canvas,this.onStatus).init();
  try{this.device=await adapter.requestDevice();}catch(e){this.onStatus("WebGPU device unavailable · using Canvas fallback.");return new VCFSceneCanvasFallback(this.canvas,this.onStatus).init();}
  const limits=this.device.limits;this.maxNodes=Math.min(MAX_NODES,Math.floor(limits.maxStorageBufferBindingSize/NODE_BYTES));this.maxEdges=Math.min(MAX_EDGES,Math.floor(limits.maxStorageBufferBindingSize/EDGE_BYTES));this.maxThumbs=Math.min(MAX_THUMBS,limits.maxTextureArrayLayers);
  const format=navigator.gpu.getPreferredCanvasFormat(),module=this.device.createShaderModule({code:WGSL}),compilation=await module.getCompilationInfo(),errors=compilation.messages.filter(m=>m.type==="error");
  if(errors.length){this.device.destroy();this.device=null;throw new Error("WGSL compile failed: "+errors.map(e=>e.message).join("; "));}
  this.bindLayout=this.device.createBindGroupLayout({entries:[{binding:0,visibility:GPUShaderStage.VERTEX,buffer:{type:"read-only-storage"}},{binding:1,visibility:GPUShaderStage.VERTEX,buffer:{type:"read-only-storage"}},{binding:2,visibility:GPUShaderStage.FRAGMENT,texture:{sampleType:"float",viewDimension:"2d-array"}},{binding:3,visibility:GPUShaderStage.FRAGMENT,sampler:{type:"filtering"}}]});
  const layout=this.device.createPipelineLayout({bindGroupLayouts:[this.bindLayout]}),blend={color:{srcFactor:"src-alpha",dstFactor:"one-minus-src-alpha",operation:"add"},alpha:{srcFactor:"one",dstFactor:"one-minus-src-alpha",operation:"add"}};
  this.nodePipeline=this.device.createRenderPipeline({layout,vertex:{module,entryPoint:"node_vs"},fragment:{module,entryPoint:"node_fs",targets:[{format,blend}]},primitive:{topology:"triangle-list"}});
  this.edgePipeline=this.device.createRenderPipeline({layout,vertex:{module,entryPoint:"edge_vs"},fragment:{module,entryPoint:"edge_fs",targets:[{format,blend}]},primitive:{topology:"triangle-list"}});
  this.texture=this.device.createTexture({size:{width:128,height:128,depthOrArrayLayers:this.maxThumbs},dimension:"2d",format:"rgba8unorm",usage:GPUTextureUsage.TEXTURE_BINDING|GPUTextureUsage.COPY_DST});this.sampler=this.device.createSampler({magFilter:"linear",minFilter:"linear"});this.view=this.texture.createView({dimension:"2d-array",arrayLayerCount:this.maxThumbs});
  this.context=this.canvas.getContext("webgpu");if(!this.context){this.device.destroy();this.device=null;return new VCFSceneCanvasFallback(this.canvas,this.onStatus).init();}this.context.configure({device:this.device,format,alphaMode:"premultiplied"});
  this.ensureBuffer("nodes",16);this.ensureBuffer("edges",16);this.device.lost.then(info=>this.onStatus("GPU device lost: "+info.message+" · reload to retry."));this.onStatus("VCF WebGPU ready · reusable buffers enabled.");return this;
 }
 ensureBuffer(kind,required){const node=kind==="nodes",current=node?this.nodeCapacity:this.edgeCapacity;if(required<=current)return;const capacity=nextCapacity(required,current,this.device.limits.maxStorageBufferBindingSize),buffer=this.device.createBuffer({size:capacity,usage:GPUBufferUsage.STORAGE|GPUBufferUsage.COPY_DST}),old=node?this.nodeBuffer:this.edgeBuffer;if(node){this.nodeBuffer=buffer;this.nodeCapacity=capacity;}else{this.edgeBuffer=buffer;this.edgeCapacity=capacity;}if(old)this.device.queue.onSubmittedWorkDone().then(()=>old.destroy()).catch(()=>old.destroy());}
 setScene({nodes=[],edges=[]}){if(nodes.length>this.maxNodes||edges.length>this.maxEdges)throw new RangeError("VCF scene exceeds device limits: "+this.maxNodes+" nodes / "+this.maxEdges+" edges.");const nb=new ArrayBuffer(Math.max(16,nodes.length*NODE_BYTES)),nv=new DataView(nb);nodes.forEach((n,i)=>{if(!Number.isFinite(n.x)||!Number.isFinite(n.y)||Math.abs(n.x)>1||Math.abs(n.y)>1)throw new RangeError("node coordinates must be normalized to [-1,1]");if(![0,1,2].includes(n.integrity??0))throw new RangeError("invalid integrity state");if(!Number.isInteger(n.textureIndex??0)||(n.textureIndex??0)<0||(n.textureIndex??0)>=this.maxThumbs)throw new RangeError("thumbnail index exceeds device limit");if(!Number.isFinite(n.size??.035)||(n.size??.035)<=0||(n.size??.035)>.25)throw new RangeError("invalid node size");const o=i*NODE_BYTES;nv.setFloat32(o,n.x,true);nv.setFloat32(o+4,n.y,true);nv.setFloat32(o+8,n.size??.035,true);nv.setUint32(o+12,n.integrity??0,true);nv.setUint32(o+16,n.kind??0,true);nv.setUint32(o+20,n.textureIndex??0,true);});const eb=new ArrayBuffer(Math.max(16,edges.length*EDGE_BYTES)),ev=new DataView(eb);edges.forEach((e,i)=>{const v=[e.ax,e.ay,e.bx,e.by];if(!v.every(Number.isFinite)||v.some(x=>Math.abs(x)>1)||Math.hypot(e.bx-e.ax,e.by-e.ay)<.0001)throw new RangeError("invalid edge endpoints");const o=i*EDGE_BYTES;v.forEach((x,j)=>ev.setFloat32(o+j*4,x,true));ev.setUint32(o+16,e.direction==="reverse"?1:0,true);});this.ensureBuffer("nodes",nb.byteLength);this.ensureBuffer("edges",eb.byteLength);this.device.queue.writeBuffer(this.nodeBuffer,0,nb);this.device.queue.writeBuffer(this.edgeBuffer,0,eb);this.nodes=nodes;this.edges=edges;this.render();}
 async uploadThumbnail(layer,image){if(!Number.isInteger(layer)||layer<1||layer>=this.maxThumbs)throw new RangeError("thumbnail layer exceeds device limit");const c=document.createElement("canvas");c.width=128;c.height=128;const ctx=c.getContext("2d");ctx.fillStyle="#15252c";ctx.fillRect(0,0,128,128);const scale=Math.max(128/image.width,128/image.height),w=image.width*scale,h=image.height*scale;ctx.drawImage(image,(128-w)/2,(128-h)/2,w,h);this.device.queue.copyExternalImageToTexture({source:c},{texture:this.texture,origin:{x:0,y:0,z:layer}},{width:128,height:128});}
 render(){if(!this.device||!this.context)return;const bind=this.device.createBindGroup({layout:this.bindLayout,entries:[{binding:0,resource:{buffer:this.nodeBuffer}},{binding:1,resource:{buffer:this.edgeBuffer}},{binding:2,resource:this.view},{binding:3,resource:this.sampler}]}),enc=this.device.createCommandEncoder(),pass=enc.beginRenderPass({colorAttachments:[{view:this.context.getCurrentTexture().createView(),clearValue:{r:.035,g:.065,b:.08,a:1},loadOp:"clear",storeOp:"store"}]});if(this.edges.length){pass.setPipeline(this.edgePipeline);pass.setBindGroup(0,bind);pass.draw(6,this.edges.length);}if(this.nodes.length){pass.setPipeline(this.nodePipeline);pass.setBindGroup(0,bind);pass.draw(6,this.nodes.length);}pass.end();this.device.queue.submit([enc.finish()]);}
 destroy(){this.nodeBuffer?.destroy();this.edgeBuffer?.destroy();this.texture?.destroy();this.device?.destroy();this.device=null;}
}
