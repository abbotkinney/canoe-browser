import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";
import crypto from "node:crypto";
import { BANDS, isHam, slipEncode, SlipDecoder, KissDecoder, parseCmdline, newUuid, validUuid, checkRouterUrl, checkLlmUrl,
         askLlm, CanoeVM, helloFrame, actionFrame, ROUTER_URL, CHANNEL } from "../vm/canoe-vm.js";

const load = f => { const ctx = { module: { exports: {} }, crypto: globalThis.crypto, TextEncoder, TextDecoder, btoa, atob };
  vm.runInNewContext(fs.readFileSync(new URL("../vm/" + f, import.meta.url), "utf8"), ctx); return ctx.module.exports; };
const Q6 = load("q6sled.js"), RADIO = load("radio.js");
const sha = f => crypto.createHash("sha256").update(fs.readFileSync(new URL("../vm/" + f, import.meta.url))).digest("hex");

test("vendored hark-lweb VM files are byte-identical to harmony-vm-pages 3f9619c", () => {
  assert.equal(sha("radio.js"), "437b6109e51bc864d4eb3bfb91e0b57e25ac78fede59a27112e79f84c61e5569");
  assert.equal(sha("q6sled.js"), "d488c6fc418a8ae5d4e2498caa381da661b734717b96942fc0eea49b7566278b");
  assert.equal(RADIO.CHANNEL, CHANNEL);
});

test("14 bands match the node's band router; ham bands are the amateur ones", () => {
  assert.equal(BANDS.length, 14);
  assert.deepEqual(BANDS.map(b => b.band).sort(), ["2.4GHz", "433MHz", "868MHz", "915MHz", "ham:20m", "ham:2m", "ham:33cm", "ham:40m",
    "ham:70cm", "ham:aredn2.4", "ham:aredn3.4", "ham:aredn5.8", "meshcore:eu", "meshcore:us"]);
  for (const b of BANDS) { assert.match(b.band, /^[A-Za-z0-9.:_-]{1,16}$/); assert.equal(isHam(b.band), b.rules.startsWith("fcc-part97"), b.band); }
  assert.match(BANDS.find(b => b.band === "meshcore:us").label, /910\.525/);
});

test("SLIP and KISS framing", () => {
  for (const p of [[1, 2, 3], [0xC0], [0xDB], [0xC0, 0xDB, 0xDC, 0xDD], Array.from({ length: 255 }, (_, i) => i)]) {
    assert.deepEqual([...new SlipDecoder().push(slipEncode(Uint8Array.from(p)))[0]], p);
  }
  const d = new SlipDecoder(); assert.equal(d.push(slipEncode(new Uint8Array(300))).length, 0); assert.equal(d.dropped, 1);
  const k = new KissDecoder();
  const kiss = Uint8Array.from([0xC0, 0x00, 1, 2, 0xDB, 0xDC, 3, 0xC0, 0xC0, 0x06, 9, 9, 0xC0]);  // data frame + a non-data command
  assert.deepEqual(k.push(kiss).map(x => [...x]), [[1, 2, 0xC0, 3]]);
});

test("kernel cmdline: vm_uuid, bands, console; junk ignored", () => {
  const u = newUuid(); assert.ok(validUuid(u)); assert.equal(u[14], "4");
  const c = parseCmdline(`root=/dev/sda rw console=ttyS0 vm_uuid=${u.toUpperCase()} bands=meshcore:us,ham:2m quiet`);
  assert.equal(c.vm_uuid, u); assert.deepEqual(c.bands, ["meshcore:us", "ham:2m"]); assert.equal(c.console, "ttyS0");
  assert.deepEqual(c.flags, ["rw", "quiet"]); assert.equal(c.errors.length, 0);
  const bad = parseCmdline("vm_uuid=nope bands=146MHz console=tty0 a<b=1");
  assert.equal(bad.vm_uuid, null); assert.deepEqual(bad.bands, []); assert.equal(bad.errors.length, 4);
  assert.ok(parseCmdline("x".repeat(600)).errors.length);
  assert.ok(!validUuid("00000000-0000-0000-0000-000000000000"));
});

test("router URL is fixed; LLM URL must be loopback with no tokens", () => {
  assert.equal(checkRouterUrl(ROUTER_URL), "ws://127.0.0.1:8915/");
  for (const u of ["ws://0.0.0.0:8915/", "ws://127.0.0.1:8915/?token=x", "wss://example.com/", "ws://127.0.0.1:9999/"]) assert.throws(() => checkRouterUrl(u));
  assert.equal(checkLlmUrl("http://127.0.0.1:11434"), "http://127.0.0.1:11434");
  assert.equal(checkLlmUrl("http://localhost:11434/"), "http://localhost:11434");
  for (const u of ["https://api.openai.com/", "http://0.0.0.0:11434", "http://127.0.0.1:11434/?key=x", "http://u:p@localhost:11434",
                   "http://192.168.1.5:11434", "http://localhost:11434/api/generate", "file:///etc/passwd", "javascript:alert(1)"]) assert.throws(() => checkLlmUrl(u), u);
});

test("LLM answer is text only and goes to localhost only", async () => {
  const calls = [];
  const fake = async (url, opt) => { calls.push({ url, opt }); return { ok: true, json: async () => ({ response: "rm -rf / is not run" }) }; };
  assert.equal(await askLlm("http://127.0.0.1:11434", "llama3.2", "hi", fake), "rm -rf / is not run");
  assert.equal(calls[0].url, "http://127.0.0.1:11434/api/generate"); assert.equal(calls[0].opt.credentials, "omit");
  await assert.rejects(askLlm("https://evil.example", "m", "hi", fake)); assert.equal(calls.length, 1);
});

test("the VM steps RP-13 frames from ttyS0 and emits SLIP", () => {
  const out = []; const v = new CanoeVM(Q6, { serial: (slip, f) => out.push([slip, f]) });
  assert.equal(v.input(helloFrame(42)), 0); assert.equal(v.state.tick, 1); assert.equal(v.state.ram[1], 42);
  assert.equal(v.input(actionFrame([1, 2, 3, 4])), 0); assert.notEqual(v.state.acc, 0);
  const acc = v.state.acc; assert.equal(v.input(actionFrame([1, 2, 3, 4], true)), 0); assert.equal(v.state.acc, 0, "reverse undoes acc");
  assert.equal(v.input(new Uint8Array(5)), 4);   // wrong length -> HB_TRAP_RP13E_DENY
  v.output(helloFrame(1)); assert.deepEqual([...new SlipDecoder().push(out[0][0])[0]], [...helloFrame(1)]);
  assert.equal(v.snapshot().length, 268); assert.match(v.hash(), /^[0-9a-f]{16}$/);
});

test("radios are listen-only: no writer is ever taken from WebSerial or Bluetooth", () => {
  const page = fs.readFileSync(new URL("../vm/index.html", import.meta.url), "utf8");
  assert.ok(!/writable|getWriter|writeValue|writeValueWith/.test(page));
  for (const id of ["c-bc", "c-ws", "c-serial", "c-ble", "c-llm"]) assert.match(page, new RegExp(`id="${id}"(?![^>]*checked)`), id);
  assert.ok(!/innerHTML\s*=/.test(page), "no innerHTML in the VM page");
});
