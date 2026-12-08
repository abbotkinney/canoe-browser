#!/usr/bin/env node
"use strict";

// Run from the repository root: node prototype/transport-benchmark-tests.js
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const html = fs.readFileSync(path.join(__dirname,"transport-benchmark.html"),"utf8");
const match = html.match(/<script>([\s\S]*?)<\/script>/i);
assert.ok(match,"benchmark analyzer must include its local script");
class Element {
 constructor(value=""){this.value=value;this.innerHTML="";this.handlers={};}
 addEventListener(name,fn){this.handlers[name]=fn;}
 click(){assert.ok(this.handlers.click);this.handlers.click();}
}
const sample=`event,seq,timestamp_ms,frame_bytes,payload_bytes,hop
TX,1,0,40,27,0
RX,1,80,40,27,1
TX,2,10,40,27,0
TX,2,50,40,27,0
RX,2,130,40,27,1
TX,3,20,40,27,0
TX,4,30,40,27,0
RX,4,220,40,27,1
RX,4,225,40,27,1
TX,5,40,40,27,0
RX,5,310,40,27,1`;
const els={csv:new Element(sample),result:new Element(),analyze:new Element(),clear:new Element()};
vm.runInNewContext(match[1],{document:{getElementById:id=>els[id]},Number,String,Map,Math,Array,Error,console});
assert.match(els.result.innerHTML,/80\.00%/);
assert.match(els.result.innerHTML,/2787\.10 bit\/s/);
assert.match(els.result.innerHTML,/Retries/);
assert.match(els.result.innerHTML,/Duplicate receives/);
assert.match(els.result.innerHTML,/Median latency/);
assert.match(els.result.innerHTML,/p95 latency/);
els.csv.value="event,seq,timestamp_ms,frame_bytes,payload_bytes,hop\\nTX,1,0,49,20,0\\nACK,1,50,49,20,0";
els.analyze.click();
assert.match(els.result.innerHTML,/ACK round-trip/);
assert.match(els.result.innerHTML,/3200\\.00 bit\\/s/);
assert.match(els.result.innerHTML,/50\\.00 ms/);
els.csv.value="event,seq\nTX,1";
els.analyze.click();
assert.match(els.result.innerHTML,/Missing required CSV column/);
els.clear.click();
assert.equal(els.csv.value,"");
assert.equal(els.result.innerHTML,"");
console.log("Transport benchmark analyzer smoke tests passed.");
