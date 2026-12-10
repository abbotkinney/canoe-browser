/* Optional offline WebGPU point layer for Canoe/VCF visualizations.
 * Input is presentation-only normalized data; it never changes VCF wire bytes.
 */
const SHADER = [
"struct Point { x:f32, y:f32, r:f32, g:f32, b:f32, a:f32 };",
"@group(0) @binding(0) var<storage, read> points: array<Point>;",
"struct Out { @builtin(position) position: vec4<f32>, @location(0) uv: vec2<f32>, @location(1) color: vec4<f32> };",
"@vertex fn vs(@builtin(vertex_index) v:u32, @builtin(instance_index) i:u32)->Out {",
" let corners=array<vec2<f32>,6>(vec2(-1.0,-1.0),vec2(1.0,-1.0),vec2(-1.0,1.0),vec2(-1.0,1.0),vec2(1.0,-1.0),vec2(1.0,1.0));",
" let p=points[i]; let q=corners[v]; var o:Out;",
" o.position=vec4(p.x+q.x*0.012,p.y+q.y*0.012,0.0,1.0); o.uv=q; o.color=vec4(p.r,p.g,p.b,p.a); return o;",
"}",
"@fragment fn fs(i:Out)->@location(0) vec4<f32> { if(dot(i.uv,i.uv)>1.0){discard;} return i.color; }"
].join("\n");
export class CanoeWebGPUPointLayer {
 constructor(canvas){this.canvas=canvas;this.device=null;this.points=[];}
 async init(){
  if(!navigator.gpu)throw new Error("WebGPU unavailable; use the existing DOM/Canvas fallback.");
  const adapter=await navigator.gpu.requestAdapter();if(!adapter)throw new Error("No WebGPU adapter.");
  this.device=await adapter.requestDevice();this.context=this.canvas.getContext("webgpu");
  this.format=navigator.gpu.getPreferredCanvasFormat();
  this.context.configure({device:this.device,format:this.format,alphaMode:"premultiplied"});
  const module=this.device.createShaderModule({code:SHADER});
  this.pipeline=this.device.createRenderPipeline({layout:"auto",vertex:{module,entryPoint:"vs"},fragment:{module,entryPoint:"fs",targets:[{format:this.format}]},primitive:{topology:"triangle-list"}});
  return this;
 }
 setPoints(points){
  if(!Array.isArray(points))throw new TypeError("points must be an array");
  this.points=points.map(p=>{const v=[p.x,p.y,p.r??0.35,p.g??0.85,p.b??0.72,p.a??1];if(!v.every(Number.isFinite)||Math.abs(v[0])>1||Math.abs(v[1])>1)throw new RangeError("point coordinates must be finite normalized clip coordinates");return v;});
  this.render();
 }
 render(){
  if(!this.device||!this.pipeline)return;
  const values=this.points.length?new Float32Array(this.points.flat()):new Float32Array([0,0,0,0,0,0]);
  const buffer=this.device.createBuffer({size:Math.max(24,values.byteLength),usage:GPUBufferUsage.STORAGE|GPUBufferUsage.COPY_DST});
  this.device.queue.writeBuffer(buffer,0,values);
  const bind=this.device.createBindGroup({layout:this.pipeline.getBindGroupLayout(0),entries:[{binding:0,resource:{buffer}}]});
  const encoder=this.device.createCommandEncoder(),view=this.context.getCurrentTexture().createView();
  const pass=encoder.beginRenderPass({colorAttachments:[{view,clearValue:{r:0.035,g:0.055,b:0.075,a:1},loadOp:"clear",storeOp:"store"}]});
  if(this.points.length){pass.setPipeline(this.pipeline);pass.setBindGroup(0,bind);pass.draw(6,this.points.length);}
  pass.end();this.device.queue.submit([encoder.finish()]);
  this.device.queue.onSubmittedWorkDone().finally(()=>buffer.destroy());
 }
 destroy(){this.device?.destroy();this.device=null;}
}
