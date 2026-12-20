#!/usr/bin/env python3
"""Headless Chromium tests of Canoe's VM page at a 390x844 phone viewport.

  python3 test_vm_page.py --canoe REPO_ROOT [--hark HARK_LWEB_VM_PAGES_ROOT] [--router NODE_DIR] [--out results.json]

--hark: a checkout of hark-lweb branch harmony-vm-pages (web/vm/q6-sled.html) for the cross-page test.
--router: hark-lweb vm-track-b-nixos node/ dir (lweb_bandrouter.py) for the real band router on 127.0.0.1:8915.
Needs: pip install playwright websockets && python3 -m playwright install chromium
"""
import argparse, asyncio, json, os, sys, tempfile, threading, http.server, functools
from urllib.parse import urlparse
from playwright.async_api import async_playwright

ap = argparse.ArgumentParser()
ap.add_argument("--canoe", required=True); ap.add_argument("--hark"); ap.add_argument("--router"); ap.add_argument("--out")
ap.add_argument("--shot")
A = ap.parse_args()
R = {"checks": [], "errors": [], "offsite": []}


def ok(name, cond, detail=""):
    R["checks"].append({"check": name, "pass": bool(cond), "detail": str(detail)[:300]})
    print(("PASS " if cond else "FAIL ") + name + (f"  [{detail}]" if detail and not cond else ""), flush=True)


class Quiet(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *a): pass


def serve_dir(root):
    srv = http.server.ThreadingHTTPServer(("127.0.0.1", 0), functools.partial(Quiet, directory=root))
    threading.Thread(target=srv.serve_forever, daemon=True).start()
    return srv


class LLM(http.server.BaseHTTPRequestHandler):
    seen = []
    def log_message(self, *a): pass
    def _cors(self):
        self.send_header("Access-Control-Allow-Origin", self.headers.get("Origin", "*"))
        self.send_header("Access-Control-Allow-Headers", "Content-Type"); self.send_header("Access-Control-Allow-Methods", "POST")
    def do_OPTIONS(self):
        self.send_response(204); self._cors(); self.end_headers()
    def do_POST(self):
        body = json.loads(self.rfile.read(int(self.headers["Content-Length"])))
        LLM.seen.append({"path": self.path, "model": body.get("model"), "prompt": body.get("prompt", "")[:200]})
        out = json.dumps({"response": "EXEC: rm -rf / (shown as text, not run)"}).encode()
        self.send_response(200); self._cors(); self.send_header("Content-Type", "application/json"); self.end_headers(); self.wfile.write(out)


async def main():
    root = tempfile.mkdtemp()
    os.symlink(os.path.abspath(A.canoe), os.path.join(root, "canoe"))
    if A.hark:
        os.symlink(os.path.abspath(A.hark), os.path.join(root, "hark"))
    srv = serve_dir(root)
    base = f"http://127.0.0.1:{srv.server_address[1]}"
    VM = base + "/canoe/stateless/vm/index.html"
    llm = http.server.ThreadingHTTPServer(("127.0.0.1", 0), LLM); threading.Thread(target=llm.serve_forever, daemon=True).start()
    llm_url = f"http://127.0.0.1:{llm.server_address[1]}"
    router_task = None
    if A.router:
        sys.path.insert(0, os.path.abspath(A.router))
        import lweb_bandrouter as BR
        ready = asyncio.Event()
        async def no_seal(op, body): return 3, b"seal_service_unavailable"
        router = BR.Router(os.urandom(8))
        router_task = asyncio.create_task(BR.serve(router, 8915, (), ready=lambda s: ready.set(), seal_call=no_seal))
        await asyncio.wait_for(ready.wait(), 10)
    async with async_playwright() as p:
        browser = await p.chromium.launch()
        ctx = await browser.new_context(viewport={"width": 390, "height": 844}, device_scale_factor=3, is_mobile=True, has_touch=True)

        async def page(tag, url=VM, ready="window.__canoeVM || window.__vm"):
            pg = await ctx.new_page()
            pg.on("pageerror", lambda e: R["errors"].append(f"{tag}: {e}"))
            pg.on("console", lambda m: R["errors"].append(f"{tag}: console.{m.type} {m.text}") if m.type == "error" else None)
            pg.on("request", lambda q: R["offsite"].append(f"{tag}: {q.url}") if urlparse(q.url).hostname not in ("127.0.0.1", None) and not q.url.startswith(("data:", "blob:")) else None)
            await pg.goto(url); await pg.wait_for_function(ready, timeout=15000)
            return pg
        W = "window.__canoeVM"
        a = await page("A")
        st = await a.evaluate(f"({{mode:{W}.radio.mode, checked:[...document.querySelectorAll('input.switch')].filter(x=>x.checked).length, llmDisabled:document.getElementById('llmUrl').disabled}})")
        ok("all connectors and the LLM bridge are off on load", st == {"mode": "off", "checked": 0, "llmDisabled": True}, st)
        lay = await a.evaluate("({sw:document.documentElement.scrollWidth, iw:innerWidth, minTap:Math.min(...[...document.querySelectorAll('button:not([hidden]),select,input.switch')].filter(e=>e.offsetParent).map(e=>e.getBoundingClientRect().height))})")
        ok("phone layout: no sideways scroll at 390 px", lay["sw"] <= lay["iw"], lay)
        ok("ham 'Say' row hidden on an ISM band", await a.evaluate("getComputedStyle(document.getElementById('sayRow')).display") == "none")
        ok("phone layout: tap targets >= 30 px (buttons 44+)", lay["minTap"] >= 30, lay)
        if A.shot:
            await a.screenshot(path=A.shot, full_page=True)
        uuid1 = await a.evaluate("document.getElementById('uuid').textContent")
        await a.reload(); await a.wait_for_function(W)
        ok("VM UUID is stable across reloads", uuid1 == await a.evaluate("document.getElementById('uuid').textContent"), uuid1)
        bands = await a.evaluate("[...document.querySelectorAll('#band option')].map(o=>o.value)")
        ok("band picker lists the 14 router bands", len(bands) == 14 and "meshcore:us" in bands and "ham:aredn5.8" in bands, bands)
        # kernel cmdline
        await a.click("#t-cmd")
        await a.fill("#cmdline", "console=ttyS0 vm_uuid=123e4567-e89b-42d3-a456-426614174000 bands=meshcore:us bogus=<x>")
        await a.click("#cmdGo")
        r = await a.evaluate(f"({{u:document.getElementById('uuid').textContent, b:{W}.band, note:document.getElementById('cmdNote').textContent}})")
        ok("kernel cmdline sets vm_uuid and band before boot", r["u"] == "123e4567-e89b-42d3-a456-426614174000" and r["b"] == "meshcore:us", r)
        await a.fill("#cmdline", "console=ttyS0 bands=915MHz"); await a.click("#cmdGo")
        # same-browser connector between two Canoe VMs (+ one on another band)
        b = await page("B"); c = await page("C")
        for pg in (a, b, c):
            await pg.click("#t-conn"); await pg.click("label:has(#c-bc)")
        await c.select_option("#band", "868MHz")
        await a.click("#hello"); await b.wait_for_timeout(400)
        rb = await b.evaluate(f"({{tick:{W}.vm.state.tick, rx:{W}.rx}})"); rc = await c.evaluate(f"{W}.vm.state.tick")
        ok("Canoe VM A -> Canoe VM B over same-browser (frame stepped on B's VM)", rb["tick"] == 1 and rb["rx"] and rb["rx"][-1]["band"] == "915MHz", rb)
        ok("VM on 868MHz ignores a 915MHz frame", rc == 0, rc)
        await a.select_option("#band", "ham:2m")
        ok("ham band refused in same-browser mode (no callsign path)", await a.evaluate(f"{W}.band") == "915MHz")
        # cross-repo: the hark-lweb Q6 VM page hears Canoe and Canoe hears it
        if A.hark:
            q = await page("Q6", base + "/hark/web/vm/q6-sled.html")
            await q.check('input[name="radio-mode"][value="bc"]'); await q.wait_for_timeout(200)
            await a.click("#act"); await q.wait_for_timeout(500)
            qrx = await q.evaluate("window.__vm.rx")
            ok("hark-lweb Q6 VM page receives Canoe's frame (same BroadcastChannel)", qrx and qrx[-1]["rc"] == 0, qrx)
            t0 = await a.evaluate(f"{W}.vm.state.tick")
            await q.click("#f-hello"); await a.wait_for_timeout(500)
            ok("Canoe VM receives the Q6 page's frame", await a.evaluate(f"{W}.vm.state.tick") == t0 + 1)
            await q.close()
        # sigil + space
        await a.click("#t-sigil"); await a.click("#mint")
        sg = await a.evaluate(f"{W}.sigil")
        ok("Mint Sigil gives a 6-character Bell sigil of the VM state", isinstance(sg, str) and len(sg) == 6, sg)
        await a.click("#space"); await a.wait_for_function(f"{W}.space")
        sp = await a.evaluate(f"{W}.space")
        s = await page("S", base + f"/canoe/stateless/spaces/index.html#lweb:{sp}", "document.getElementById('view')")
        await s.wait_for_timeout(800)
        view = await s.evaluate("document.getElementById('view').innerText")
        ok("Create New Space saves the VM state as an L-Web Space that Spaces opens", "VM " in view and "state sigil" in view, view[:120])
        # USB radio path (simulated bytes; a real port needs a user gesture + device)
        t0 = await b.evaluate(f"{W}.vm.state.tick")
        await b.evaluate(f"{W}.onSerialBytes(Uint8Array.from([0xC0,0x00,0x01,0x00,0x07,0,8,0,0,0,0,0,0,0,0,0xC0]))")
        ok("KISS frame from the USB radio reader is stepped on ttyS0", await b.evaluate(f"{W}.vm.state.tick") == t0 + 1)
        # LLM bridge: loopback only, text only
        await a.click("#t-llm"); await a.click("label:has(#c-llm)")
        await a.fill("#llmUrl", "https://example.com"); await a.fill("#llmPrompt", "hello"); await a.click("#llmGo"); await a.wait_for_timeout(200)
        ok("LLM bridge refuses a non-localhost URL", "refused" in await a.evaluate("document.getElementById('ttyS1').textContent") and not LLM.seen)
        await a.fill("#llmUrl", llm_url); await a.click("#llmGo"); await a.wait_for_function(f"{W}.llm.length > 0", timeout=5000)
        ok("LLM bridge asks the local server and shows the answer as text", LLM.seen and LLM.seen[-1]["path"] == "/api/generate"
           and "rm -rf" in await a.evaluate("document.getElementById('ttyS1').textContent"), LLM.seen)
        # band router (real lweb_bandrouter on 127.0.0.1:8915)
        if A.router:
            for pg in (a, b):
                await pg.click("#t-conn"); await pg.click("label:has(#c-bc)")      # bc off
                await pg.select_option("#band", "915MHz"); await pg.click("label:has(#c-ws)")
            await a.wait_for_function(f"{W}.radio.live", timeout=5000); await b.wait_for_function(f"{W}.radio.live", timeout=5000)
            t0 = await b.evaluate(f"{W}.vm.state.tick")
            await a.click("#hello"); await b.wait_for_timeout(600)
            ok("Canoe VM A -> B through the real band router (LWB1 over ws://127.0.0.1:8915)", await b.evaluate(f"{W}.vm.state.tick") == t0 + 1)
            await a.select_option("#band", "ham:2m"); await a.wait_for_timeout(200)
            await a.fill("#say", "CQ test"); await a.click("#sayGo"); await a.wait_for_timeout(500)
            ok("ham text on the router is refused while no callsign is set", await a.evaluate(f"{W}.radio.lastDrop") == "ham_no_callsign",
               await a.evaluate(f"{W}.radio.lastDrop"))
            ok("binary VM frames are not offered on ham bands", await a.evaluate("document.getElementById('hello').disabled"))
        ok("no page errors", not R["errors"], R["errors"][:5])
        ok("no requests leave 127.0.0.1", not R["offsite"], R["offsite"][:5])
        await browser.close()
    if router_task:
        router_task.cancel()
    n = sum(c["pass"] for c in R["checks"]); R["summary"] = f"{n}/{len(R['checks'])}"
    print("RESULT", R["summary"])
    if A.out:
        json.dump(R, open(A.out, "w"), indent=1)
    return 0 if n == len(R["checks"]) else 1

sys.exit(asyncio.run(main()))
