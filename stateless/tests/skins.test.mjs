import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";

const pages = ["index.html", "bell/index.html", "chirp/index.html", "spaces/index.html", "tv/index.html", "socal/index.html"];

test("every Canoe page loads the skin before it paints", () => {
  for (const p of pages) {
    const s = fs.readFileSync(p, "utf8");
    assert.ok(s.indexOf("skin.js") > 0 && s.indexOf("skin.js") < s.indexOf("</head>"), p);
  }
});

test("the dock fits one row on a phone", () => {
  const s = fs.readFileSync("index.html", "utf8"), dock = s.match(/<nav id="dock"[^>]*>(.*?)<\/nav>/s)[1];
  assert.ok((dock.match(/<(a|button)\b/g) || []).length <= 6);
  assert.match(s, /grid-auto-flow:column/);
});

test("skins match the Android app and apply as CSS variables", () => {
  const props = {}, store = new Map();
  const doc = { readyState: "complete", documentElement: { style: { setProperty: (k, v) => (props[k] = v) }, dataset: {} },
    head: { appendChild() {} }, body: { appendChild() {} }, querySelector: () => null, createElement: () => ({ style: {}, setAttribute() {}, append() {}, appendChild() {} }) };
  const win = { addEventListener() {} };
  const ctx = { document: doc, window: win, localStorage: { getItem: k => store.get(k) ?? null, setItem: (k, v) => store.set(k, v) } };
  vm.runInNewContext(fs.readFileSync("skin.js", "utf8"), ctx);
  const S = win.CanoeSkin;
  assert.deepEqual(Object.values(S.skins).map(s => s.label), ["Sunlight", "LWeb", "Quiet"]);
  assert.equal(props["--bg"], "#F8EBC3");                       // Sunlight (boat yellow) by default
  assert.equal(props["color-scheme"], "light");
  S.set("lweb"); assert.equal(props["--bg"], "#101827"); assert.equal(store.get("canoe.skin.v2"), "lweb");
  S.set("nope"); assert.equal(store.get("canoe.skin.v2"), "lweb");
});
