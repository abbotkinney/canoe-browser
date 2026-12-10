import test from "node:test";
import assert from "node:assert/strict";
import "../prototype/vcf-wire.js";

const W=globalThis.VCFWire;
const fields={source:1,destination:2,spreadingFactor:7,bandwidth:1,subjectHash:0x0123456789abcdefn};
test("VCF ANNOUNCE keeps subject hash in fixed header",()=>{
 const frame=W.announceFrame(fields,7),decoded=W.decodeFrame(frame);
 assert.equal(frame.length,14);assert.equal(decoded.messageKind,W.KIND.VCF_ANNOUNCE);assert.equal(decoded.subjectHash,fields.subjectHash);assert.deepEqual(Array.from(decoded.payload),[7]);
});
test("VCF INQUIRE has empty payload and same subject hash",()=>{
 const frame=W.inquireFrame(fields),decoded=W.decodeFrame(frame);
 assert.equal(frame.length,13);assert.equal(decoded.messageKind,W.KIND.VCF_INQUIRE);assert.equal(decoded.subjectHash,fields.subjectHash);assert.equal(decoded.payload.length,0);
});
test("VCF LOCATE carries locator plus explicit forward/reverse references",()=>{
 const frame=W.locateFrame(fields,{locatorType:1,locatorBytes:new TextEncoder().encode("abcd"),forwardSubjectHash:16n,reverseSubjectHash:32n});
 const decoded=W.decodeFrame(frame),loc=W.decodeLocatePayload(decoded.payload);
 assert.equal(decoded.subjectHash,fields.subjectHash);assert.equal(loc.locatorType,1);assert.equal(new TextDecoder().decode(loc.locatorBytes),"abcd");assert.equal(loc.forwardSubjectHash,16n);assert.equal(loc.reverseSubjectHash,32n);
});
test("VCF parser rejects truncated headers and duplicate locator TLVs",()=>{
 assert.throws(()=>W.decodeFrame(new Uint8Array(12)),/shorter than 13/);
 const dup=Uint8Array.from([1,2,0,1,65,1,2,0,1,66]);
 assert.throws(()=>W.decodeLocatePayload(dup),/duplicate LOCATOR/);
});
