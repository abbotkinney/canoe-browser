#!/usr/bin/env node
"use strict";

// Dependency-free smoke tests for the inline logic in packet-inspector.html.
// Run from the repository root: node prototype/packet-inspector-tests.js
const assert = require("node:assert/strict");
const fs = require("node:fs");
const vm = require("node:vm");

const html = fs.readFileSync(require("node:path").join(__dirname, "packet-inspector.html"), "utf8");
const match = html.match(/<script>([\s\S]*?)<\/script>/i);
assert.ok(match, "packet inspector must contain an inline script");

class Element {
  constructor(value = "") { this.value = value; this.innerHTML = ""; this.handlers = {}; }
  addEventListener(name, callback) { this.handlers[name] = callback; }
  click() { assert.ok(this.handlers.click, "click handler registered"); this.handlers.click(); }
}
const elements = {
  hex: new Element("01 02 07 01 EF CD AB 89 67 45 23 01 13"),
  frameResult: new Element(),
  budgetResult: new Element(),
  maxFrame: new Element("255"),
  bitrate: new Element("9600"),
  payloads: new Element("10,20,50,100,200"),
  inspect: new Element(),
  sample: new Element(),
  calculate: new Element()
};
const context = {
  document: { getElementById: id => elements[id] },
  Uint8Array, DataView, Number, String, Array, Math, Error, RangeError, TypeError,
  parseInt, isFinite, console
};
vm.runInNewContext(match[1], context, { filename: "packet-inspector.inline.js" });

assert.match(elements.frameResult.innerHTML, /Valid frame length/);
assert.match(elements.frameResult.innerHTML, /Total frame/);
assert.match(elements.frameResult.innerHTML, /13 bytes/);
assert.match(elements.frameResult.innerHTML, /VCF_INQUIRE/);
assert.match(elements.budgetResult?.innerHTML || "", /242 bytes/);

// Exercise the actual registered handlers.
elements.hex.value = "01 02 07 01 EF CD AB 89 67 45 23 01 13 AA BB";
elements.inspect.click();
assert.match(elements.frameResult.innerHTML, /Payload.*2 bytes/);

elements.hex.value = "01 02";
elements.inspect.click();
assert.match(elements.frameResult.innerHTML, /needs at least 13/);

elements.hex.value = "01 02 GG";
elements.inspect.click();
assert.match(elements.frameResult.innerHTML, /Only hexadecimal/);

elements.hex.value = "01 02 07 01 EF CD AB 89 67 45 23 01 13";
elements.inspect.click();
elements.calculate.click();
assert.match(elements.budgetResult.innerHTML, /242 bytes/);
assert.match(elements.budgetResult.innerHTML, /27\.50 ms/);
assert.match(elements.budgetResult.innerHTML, /33 B/);

console.log("Packet inspector smoke tests passed.");
