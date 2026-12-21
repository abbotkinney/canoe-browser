#!/usr/bin/env python3
"""Headless Chromium test of the Canoe topology v2 page at a 390x844 phone viewport.

Serves the Canoe repo on 127.0.0.1 (never 0.0.0.0), optionally starts the REAL hark-lweb band
router on 127.0.0.1:8915 with a fixture overlay status, and drives the page with touch input:
pan, pinch, tap a node, route, filters, sources, legend, live layer, then offline reload.

Usage: python stateless/socal/checks/test_topology_page.py --canoe . --router PATH/TO/hark-lweb/node \
          --out topology-results.json --shots DIR
Needs: pip install playwright websockets && python -m playwright install chromium
"""
import argparse
import asyncio
import functools
import http.server
import json
import os
import sys
import threading
import time

OVERLAY = {
    "mailbox": {"state": "up", "me": "0123456789abcdef", "pub": "ff" * 32, "band": "915MHz",
                "candidates": ["203.0.113.7:4413"], "at": time.time(),
                "peers": {"2": {"state": "direct", "reason": "MNPO v3 session up, path verified by probes",
                                "cands": ["93.184.216.34:4413"], "first_direct_s": 8.2, "last_mbx_rx": time.time() - 40,
                                "paths": [{"addr": "93.184.216.34:4413", "up": True, "learned": True, "rtt_ms": 41.4, "last_rx_ago_s": 0.6},
                                          {"addr": "192.168.1.20:4413", "up": True, "learned": False, "rtt_ms": 3.1, "last_rx_ago_s": 0.3}]},
                          "3": {"state": "mailbox", "reason": "direct path lost; back on the mailbox, still trying direct",
                                "cands": None, "first_direct_s": 9.0, "last_mbx_rx": time.time() - 12, "paths": []}},
                "events": [{"t": time.time() - 300, "peer": 3, "from": "mailbox", "to": "direct", "reason": "MNPO v3 session up"},
                           {"t": time.time() - 25, "peer": 3, "from": "direct", "to": "mailbox",
                            "reason": "direct path lost; back on the mailbox, still trying direct"}]},
    "linkbridge": None,
}


def start_http(root):
    class Quiet(http.server.SimpleHTTPRequestHandler):
        def log_message(self, *a):
            pass
    srv = http.server.ThreadingHTTPServer(("127.0.0.1", 0), functools.partial(Quiet, directory=root))
    threading.Thread(target=srv.serve_forever, daemon=True).start()
    return srv


def start_router(node_dir):
    sys.path.insert(0, node_dir)
    import lweb_bandrouter as R
    ready, box = threading.Event(), {}

    def run():
        async def main():
            router = R.Router(bytes.fromhex("aa" * 8), overlay_fn=lambda: OVERLAY)
            box["stop"], box["loop"] = asyncio.Event(), asyncio.get_running_loop()

            def on_ready(server):
                box["sock"] = server.sockets[0].getsockname()
                ready.set()
            await R.serve(router, 8915, (), on_ready, None, box["stop"])
        asyncio.run(main())
    threading.Thread(target=run, daemon=True).start()
    if not ready.wait(10):
        raise RuntimeError("band router did not start")
    return box


def smoke(a):
    """Public-URL smoke test: the page loads at 390x844, shows its snapshot age, and an ONLINE refresh
    reaches the hark-lweb data branch (topology-v2-data)."""
    from playwright.sync_api import sync_playwright
    out = {"url": a.smoke}
    with sync_playwright() as p:
        b = p.chromium.launch()
        pg = b.new_context(viewport={"width": 390, "height": 844}, device_scale_factor=2.625, is_mobile=True, has_touch=True).new_page()
        errs = []
        pg.on("pageerror", lambda e: errs.append(str(e)))
        fails = []
        pg.on("requestfailed", lambda r: fails.append(f"{r.url[-80:]} {r.failure}"))
        pg.on("console", lambda m: m.type in ("error", "warning") and fails.append("console " + m.text[:160]))
        resp = pg.goto(a.smoke)
        out["status"] = resp.status if resp else None
        try:
            pg.wait_for_function("document.body.dataset.ready === '1'", timeout=90000)
        except Exception as e:  # report what the page shows instead of a bare timeout
            out.update(ok=False, error=type(e).__name__, ready=pg.evaluate("document.body.dataset.ready || null"),
                       age=pg.evaluate("document.getElementById('age')?.textContent"),
                       detail=pg.evaluate("document.getElementById('detail')?.textContent"), errors=errs, failed=fails[:20])
            pg.screenshot(path=os.path.join(a.shots, "09-public-url-not-ready.png"))
            print(json.dumps(out, indent=1))
            json.dump(out, open(a.out, "w"), indent=1)
            return 1
        out["age_before"] = pg.inner_text("#age")
        out["nodes"] = pg.evaluate("__topo.graph.nodes.size")
        pg.click("#tabs [data-tab=sources]")
        pg.click("#refresh")
        pg.wait_for_function("!document.getElementById('refresh').disabled", timeout=60000)
        out["refresh"] = pg.inner_text("#refreshmsg")
        out["age_after"] = pg.inner_text("#age")
        out["errors"] = errs
        out["failed"] = fails[:20]
        pg.screenshot(path=os.path.join(a.shots, "09-public-url-refreshed.png"))
        b.close()
    out["ok"] = out["status"] == 200 and out["nodes"] > 500 and not errs and \
        ("Updated to the snapshot" in out["refresh"] or "No newer snapshot" in out["refresh"])
    print(json.dumps(out, indent=1))
    json.dump(out, open(a.out, "w"), indent=1)
    return 0 if out["ok"] else 1


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--canoe", default=".")
    ap.add_argument("--router", help="hark-lweb node/ directory (topology-v2 branch); omit to skip the live test")
    ap.add_argument("--out", default="topology-results.json")
    ap.add_argument("--shots", default=".")
    ap.add_argument("--smoke", help="only load this public URL (e.g. the commit-pinned raw.githack page) and test an online refresh")
    a = ap.parse_args()
    if a.smoke:
        return smoke(a)
    os.makedirs(a.shots, exist_ok=True)
    srv = start_http(os.path.abspath(a.canoe))
    url = f"http://127.0.0.1:{srv.server_address[1]}/stateless/socal/index.html"
    router = start_router(os.path.abspath(a.router)) if a.router else None
    results, errors = [], []

    def check(name, ok, detail=""):
        results.append({"name": name, "ok": bool(ok), "detail": str(detail)[:300]})
        print(("PASS " if ok else "FAIL ") + name + (f"  ({detail})" if detail else ""))

    from playwright.sync_api import sync_playwright
    with sync_playwright() as p:
        b = p.chromium.launch()
        ctx = b.new_context(viewport={"width": 390, "height": 844}, device_scale_factor=2.625, is_mobile=True, has_touch=True,
                            user_agent="Mozilla/5.0 (Linux; Android 15; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Mobile Safari/537.36")
        pg = ctx.new_page()
        pg.on("pageerror", lambda e: errors.append(str(e)))
        shot = lambda n: pg.screenshot(path=os.path.join(a.shots, n))
        pg.goto(url)
        pg.wait_for_function("document.body.dataset.ready === '1'", timeout=20000)
        pg.wait_for_timeout(400)
        g = pg.evaluate("({n: __topo.graph.nodes.size, e: __topo.graph.edges.length, c: __topo.graph.counts})")
        check("snapshot loads from the stored copy", g["n"] > 500 and g["e"] > 500, g)
        age = pg.inner_text("#age")
        check("snapshot age is shown in the header", age.startswith("Snapshot ") and ("ago" in age or "just now" in age), age)
        check("map is labeled SNAPSHOT, not live", "SNAPSHOT" in pg.inner_text("#snapbadge"), pg.inner_text("#snapbadge"))
        dims = pg.evaluate("({sw: document.documentElement.scrollWidth, cw: document.getElementById('map').clientWidth, ch: document.getElementById('map').clientHeight})")
        check("fits 390 px wide with no sideways scroll", dims["sw"] <= 390 and dims["cw"] == 390 and dims["ch"] > 400, dims)
        small = pg.evaluate("""[...document.querySelectorAll('button')].filter(b => b.offsetParent).map(b => [b.textContent.trim().slice(0,18), b.getBoundingClientRect().height]).filter(x => x[1] < 40)""")
        check("visible touch targets are at least 40 px tall", not small, small)
        shot("01-map-390x844.png")

        # pan with one finger (touch -> pointer events)
        v0 = pg.evaluate("__topo.view")
        cdp = ctx.new_cdp_session(pg)

        def touch(kind, pts):
            cdp.send("Input.dispatchTouchEvent", {"type": kind, "touchPoints": [{"x": x, "y": y, "id": i} for i, (x, y) in enumerate(pts)]})
        touch("touchStart", [(200, 300)])
        for k in range(1, 9):
            touch("touchMove", [(200 + 10 * k, 300 + 6 * k)])
        touch("touchEnd", [])
        pg.wait_for_timeout(150)
        v1 = pg.evaluate("__topo.view")
        check("one-finger drag pans the map", abs(v1["panX"] - v0["panX"]) > 50, (v0, v1))
        touch("touchStart", [(180, 300), (220, 340)])
        for k in range(1, 9):
            touch("touchMove", [(180 - 8 * k, 300 - 8 * k), (220 + 8 * k, 340 + 8 * k)])
        touch("touchEnd", [])
        pg.wait_for_timeout(150)
        v2 = pg.evaluate("__topo.view")
        check("two-finger pinch zooms in", v2["scale"] > 1.5, v2)
        pg.click("#reset")
        pg.click("#plus")
        check("zoom buttons work", pg.evaluate("__topo.view.scale") > 1.4)
        pg.click("#reset")

        # tap a node that has reported evidence, then route along a reported hop
        pair = pg.evaluate("""(() => { const e = __topo.graph.edges.find(x => x.state.grade === 'reported' && !x.directed &&
            __topo.graph.nodes.get(x.a).infra && __topo.graph.nodes.get(x.b).infra && x.km > 3); return [e.a, e.b]; })()""")
        pg.evaluate(f"__topo.focus({json.dumps(pair[0])}, 30)")
        x, y = pg.evaluate(f"__topo.screenOf({json.dumps(pair[0])})")
        pg.touchscreen.tap(x, y)
        pg.wait_for_timeout(150)
        sel = pg.evaluate("__topo.selected && __topo.selected.id")
        check("tapping a node selects it and shows details", sel == pair[0] and "Edges:" in pg.inner_text("#detail"), (sel, pair[0]))
        pg.click("#routeFrom")
        pg.evaluate(f"__topo.focus({json.dumps(pair[1])}, 30)")
        x, y = pg.evaluate(f"__topo.screenOf({json.dumps(pair[1])})")
        pg.touchscreen.tap(x, y)
        pg.wait_for_timeout(100)
        pg.click("#routeTo")
        pg.wait_for_timeout(150)
        rt = pg.inner_text("#route")
        check("route between two nodes is labeled ESTIMATE (no hop observed)", rt.startswith("ESTIMATE") and "not a working route" in rt, rt[:160])
        pg.evaluate(f"__topo.focus({json.dumps(pair[0])}, 7)")
        pg.wait_for_timeout(150)
        shot("02-node-route-zoomed.png")
        pg.click("#reset")
        pg.wait_for_timeout(150)
        shot("02-node-route.png")

        # filters
        pg.click("#tabs [data-tab=filters]")
        pg.click("#gradechips [data-grade=inferred]")
        pg.click("#netchips [data-net=nwr]")
        f = pg.evaluate("({g: [...__topo.ui.grades], n: [...__topo.ui.nets]})")
        check("grade and network filters toggle", "inferred" not in f["g"] and "nwr" not in f["n"], f)
        shot("03-filters.png")
        pg.click("#gradechips [data-grade=inferred]")
        pg.click("#netchips [data-net=nwr]")

        pg.click("#tabs [data-tab=sources]")
        src = pg.inner_text("#srcrows")
        check("per-source status and age are listed", all(s in src for s in ("meshtastic", "meshcore", "aprs", "nwr")) and ("carried" in src or "ok" in src), src.replace("\n", " | ")[:200])
        shot("04-sources.png")
        pg.click("#tabs [data-tab=legend]")
        check("legend lists all five grades", pg.locator("#legend .legend-row").count() >= 5 + 4)
        shot("05-legend.png")

        # live own-node layer through the real band router
        pg.click("#tabs [data-tab=live]")
        check("live layer is off by default", not pg.is_checked("#liveToggle") and pg.inner_text("#livestate") == "Off.")
        if router:
            pg.check("#liveToggle")
            pg.wait_for_function("__topo.live && __topo.live.ok", timeout=8000)
            rows = pg.inner_text("#liverows")
            ev = pg.inner_text("#liveevents")
            check("live layer shows our peers: direct vs mailbox, latency, last seen", "direct" in rows and "mailbox" in rows and "3.1 ms" in rows, rows.replace("\n", " | "))
            check("live layer shows fallback events", "fallback" in ev, ev.replace("\n", " | ")[:200])
            check("live badge is shown only while connected", pg.is_visible("#livebadge"))
            page_text = pg.content()
            check("no addresses or keys reach the page", not any(s in page_text for s in ("93.184.216.34", "192.168.1.20", "ff" * 16)))
            shot("06-live-overlay.png")
            pg.uncheck("#liveToggle")
            pg.wait_for_timeout(100)
            check("switching the live layer off hides it", not pg.is_visible("#livebadge"))
        else:
            check("live router test skipped (no --router)", True)

        # offline: the service worker must serve the page, data and outline
        pg.evaluate("navigator.serviceWorker.ready.then(() => true)")
        pg.reload()
        pg.wait_for_function("document.body.dataset.ready === '1' && !!navigator.serviceWorker.controller", timeout=20000)
        ctx.set_offline(True)
        pg.reload()
        pg.wait_for_function("document.body.dataset.ready === '1'", timeout=20000)
        check("map opens offline from cache", pg.evaluate("__topo.graph.nodes.size") > 500)
        pg.click("#tabs [data-tab=sources]")
        pg.click("#refresh")
        pg.wait_for_function("!document.getElementById('refresh').disabled", timeout=10000)
        msg = pg.inner_text("#refreshmsg")
        check("refresh while offline keeps the stored snapshot", "stored snapshot stays" in msg, msg)
        shot("07-offline.png")
        ctx.set_offline(False)
        check("no page errors", not errors, errors)
        b.close()
    if router:
        router["loop"].call_soon_threadsafe(router["stop"].set)
    srv.shutdown()
    ok = all(r["ok"] for r in results)
    json.dump({"ok": ok, "passed": sum(r["ok"] for r in results), "total": len(results), "results": results},
              open(a.out, "w"), indent=1)
    print(f"{sum(r['ok'] for r in results)}/{len(results)} passed")
    return 0 if ok else 1


if __name__ == "__main__":
    sys.exit(main())
