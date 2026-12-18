import test from "node:test";
import assert from "node:assert/strict";
import {packHello,packFaxDelta,buildFaxTransfer,imageDataToFramebuffer} from "../field-console.js";

test("HELLO advertises FAX with the canonical RP13 table",()=>{
 const f=packHello(7,1234);
 assert.equal(f.length,13);assert.equal(f[0],1);
 assert.equal(new DataView(f.buffer).getUint16(1),7);
 assert.equal(new DataView(f.buffer).getUint16(3),4);
 assert.equal(new DataView(f.buffer).getUint32(5),0xed5de7e1);
});
test("FAX delta is one 13-byte RP13 frame",()=>{
 const f=packFaxDelta(59,new Uint8Array(10).fill(0xa5));
 assert.equal(f.length,13);assert.equal(f[0],0x12);
 assert.equal(new DataView(f.buffer).getUint16(1),59);
 assert.deepEqual([...f.slice(3)],[...new Uint8Array(10).fill(0xa5)]);
});
test("complete fax has HELLO and all 60 ordered rows",()=>{
 const frames=buildFaxTransfer(new Uint8Array(600).fill(0x5a),9);
 assert.equal(frames.length,61);assert.equal(frames[0][0],1);
 for(let row=0;row<60;row++){assert.equal(frames[row+1][0],0x12);assert.equal(new DataView(frames[row+1].buffer).getUint16(1),row);}
});
test("image pixels pack MSB-first into the 600-byte framebuffer",()=>{
 const rgba=new Uint8ClampedArray(80*60*4);
 for(let i=0;i<rgba.length;i+=4){rgba[i]=255;rgba[i+1]=255;rgba[i+2]=255;rgba[i+3]=255;}
 rgba[0]=0;rgba[1]=0;rgba[2]=0;
 const fb=imageDataToFramebuffer({width:80,height:60,data:rgba});
 assert.equal(fb.length,600);assert.equal(fb[0],0x7f);assert.equal(fb[1],0xff);
});
test("invalid node IDs and frame dimensions fail closed",()=>{
 assert.throws(()=>packHello(0));assert.throws(()=>packFaxDelta(60,new Uint8Array(10)));
 assert.throws(()=>buildFaxTransfer(new Uint8Array(599),1));
 assert.throws(()=>imageDataToFramebuffer({width:1,height:1,data:new Uint8ClampedArray(4)}));
});
