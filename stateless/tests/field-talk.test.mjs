import test from "node:test";
import assert from "node:assert/strict";
import {parseOscarRequest, fiveBitSigil, fiveBitEdge, reverseFiveBitHop} from "../field-talk.js";

test("OSCAR RESOLVE request parser accepts the intended request forms",()=>{
  assert.equal(parseOscarRequest("RESOLVE self").ok,true);
  assert.equal(parseOscarRequest("RESOLVE route:chat budget=cpu_ms:100,wall_ms:500,retries:0").ok,true);
  assert.equal(parseOscarRequest("RESOLVE obj:"+"a".repeat(64)+" budget=bytes:1024").ok,true);
});
test("OSCAR parser refuses malformed and unauthorized command forms",()=>{
  assert.equal(parseOscarRequest("APPROVE self").ok,false);
  assert.equal(parseOscarRequest("RESOLVE self budget=bytes:1").ok,false);
  assert.equal(parseOscarRequest("RESOLVE route:bad name").ok,false);
});
test("five-bit parent-child edge is reversible for all distinct pairs",()=>{
  for(let parent=0;parent<32;parent++)for(let child=0;child<32;child++){
    if(parent===child)continue;
    const edge=fiveBitEdge(parent,child);
    assert.equal(reverseFiveBitHop(parent,edge),child);
    assert.equal(reverseFiveBitHop(child,edge),parent);
  }
});
test("node IDs map deterministically to a five-bit sigil",()=>{
  for(const id of [1,2,31,32,255,1024,65534]){
    const value=fiveBitSigil(id);
    assert.ok(value>=0&&value<=31);
    assert.equal(value,fiveBitSigil(id));
  }
});
