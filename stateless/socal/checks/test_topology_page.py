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

VENICE = {"latitude": 33.9880, "longitude": -118.4650, "accuracy": 35}
PHONE = dict(viewport={"width": 390, "height": 844}, device_scale_factor=2.625, is_mobile=True, has_touch=True,
             user_agent="Mozilla/5.0 (Linux; Android 15; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Mobile Safari/537.36")


def ux_tests(p, url, shots, check):
    """Locate me (granted / denied / unavailable), resources-first initial view, clustering counts,
    near-you list order, tap-to-enlarge selection with info blip, saved view (view only), privacy."""
    from urllib.parse import urlparse
    host = urlparse(url).netloc
    b = p.chromium.launch()

    def page(**kw):
        ctx = b.new_context(**PHONE, **kw)
        pg = ctx.new_page()
        reqs, errs = [], []
        pg.on("request", lambda r: reqs.append(r.url))
        pg.on("pageerror", lambda e: errs.append(str(e)))
        pg.goto(url)
        pg.wait_for_function("document.body.dataset.ready === '1'", timeout=20000)
        pg.wait_for_timeout(500)
        return ctx, pg, reqs, errs

    settle = lambda pg: (pg.wait_for_function("!__topo.flying", timeout=5000), pg.wait_for_timeout(250))
    shot = lambda pg, n: pg.screenshot(path=os.path.join(shots, n))
    map_xy = lambda pg: pg.evaluate("(() => { const r = document.getElementById('map').getBoundingClientRect(); return [r.left, r.top, r.width, r.height]; })()")

    # ---- granted ----
    ctx, pg, reqs, errs = page(geolocation=VENICE, permissions=["geolocation"])
    v = pg.evaluate("__topo.view")
    check("UX: first open uses the readable LA metro view, not all of SoCal", pg.evaluate("document.body.dataset.view") == "default" and 30 <= v["km"] <= 90 and v["scale"] > 4, v)
    cl = pg.evaluate("""(() => { const c = __topo.clusters, b = __topo.bounds(60), per = {}, tot = {};
        for (const n of __topo.graph.nodes.values()) if (__topo.ui.nets.has(n.net) && n.lat >= b.s && n.lat <= b.n && n.lon >= b.w && n.lon <= b.e) per[n.net] = (per[n.net] || 0) + 1;
        for (const x of c) for (const [k, v] of Object.entries(x.byNet)) tot[k] = (tot[k] || 0) + v;
        return {clusters: c.length, bubbles: c.filter(x => x.count > 1).length, sum: c.reduce((s, x) => s + x.count, 0), per, tot,
                ids: new Set(c.flatMap(x => x.ids)).size, maxCount: Math.max(...c.map(x => x.count))}; })()""")
    check("UX: initial view clusters nodes into labeled bubbles", cl["bubbles"] >= 5 and cl["clusters"] < cl["sum"] / 3, cl)
    check("UX: cluster counts add up (total and per type == nodes in view, no node twice)", cl["sum"] == sum(cl["per"].values()) == cl["ids"] and cl["per"] == cl["tot"], cl)
    labels = pg.evaluate("__topo.labels")
    check("UX: major places are labeled on the initial view", sum(x in labels for x in ("Venice", "Santa Monica", "Long Beach", "Pasadena", "Burbank", "Torrance")) >= 3, labels[:20])
    grades = pg.evaluate("__topo.edgeGrades")
    check("UX: zoomed out, only strong-evidence lines are drawn", set(grades) <= {"observed", "reported", "overlay"}, grades)
    check("UX: Near list opens by default with NOAA weather radio and APRS pinned", pg.is_visible("#pane-near") and "NOAA Weather Radio" in pg.inner_text("#pinned") and "APRS" in pg.inner_text("#pinned"), pg.inner_text("#pinned")[:160])
    big = pg.evaluate("[document.getElementById('locate').getBoundingClientRect().height, document.getElementById('locate').getBoundingClientRect().width]")
    check("UX: Locate me is a large button on the map", big[0] >= 46 and big[1] >= 110, big)
    check("UX: geolocation is not requested before the tap", pg.evaluate("__topo.me") is None)
    shot(pg, "ux-initial.png")

    # L-Web spaces: a pinned bubble by Venice (no fix yet) and a Spaces tab of commit-pinned raw.githack links
    import re
    sp = pg.evaluate("__topo.spaces.map(s => s.url)")
    hitb = pg.evaluate("__topo.spacesHit")
    vx, vy = pg.evaluate("__topo.screenOfLatLon(33.985, -118.4695)")
    mx, my, mw, mh = map_xy(pg)
    check("UX: Spaces bubble is pinned above Venice, not scattered as map points", hitb and abs(mx + hitb["x"] - vx) < 1 and 30 < (vy - (my + hitb["y"])) < 60
          and len(sp) >= 9 and all(re.match(r"^https://raw\.githack\.com/abbotkinney/(canoe-browser|hark-lweb)/[0-9a-f]{40}/", u) for u in sp), (hitb, len(sp)))
    pg.touchscreen.tap(mx + hitb["x"], my + hitb["y"])
    pg.wait_for_timeout(300)
    links = pg.evaluate("[...document.querySelectorAll('#spaceslist a.space')].map(a => [a.textContent, a.href, a.target, a.getBoundingClientRect().height])")
    names = " | ".join(l[0] for l in links)
    check("UX: tapping the Spaces bubble opens the Spaces list with every named page", pg.is_visible("#pane-spaces") and len(links) == len(sp)
          and all(k in names for k in ("Canoe VM", "Ghost", "Rectifier", "Harmony", "Harmony VM", "Daemon cartridge", "Sigils", "Track B node"))
          and all(l[2] == "_blank" and l[3] >= 44 for l in links), names[:300])
    shot(pg, "ux-spaces.png")
    pg.click("#tabs [data-tab=near]")
    pg.click("#tabs [data-tab=near]")
    pg.wait_for_timeout(200)

    # tap a bubble: it grows, the map zooms in one capped step, a blip summarises it
    km0 = pg.evaluate("__topo.view.km")
    mx, my, mw, mh = map_xy(pg)
    c = pg.evaluate(f"__topo.clusters.filter(c => c.count > 3 && c.x > 70 && c.x < {mw - 70} && c.y > 110 && c.y < {mh - 110}).sort((a, b) => b.count - a.count)[0]")
    pg.touchscreen.tap(mx + c["x"], my + c["y"])
    settle(pg)
    st = pg.evaluate("({sel: __topo.sel && {kind: __topo.sel.kind, n: __topo.sel.ids.length}, km: __topo.view.km, grow: __topo.grow})")
    blip = pg.inner_text("#blip") if pg.is_visible("#blip") else ""
    check("UX: tapping a bubble enlarges it, zooms in one capped step and shows a blip", st["sel"] and st["sel"]["kind"] == "cluster" and st["sel"]["n"] == c["count"]
          and st["grow"] > .9 and abs(st["km"] - max(6, km0 / 2)) < .5 and "nodes here" in blip and "Best link" in blip, (st, km0, blip[:120]))

    # locate me (granted)
    pg.wait_for_timeout(600)
    saved_before = pg.evaluate("localStorage.getItem(__topo.VIEW_KEY)")
    before = len(reqs)
    pg.click("#locate")
    pg.wait_for_function("__topo.me !== null", timeout=8000)
    settle(pg)
    me = pg.evaluate("__topo.me"); v = pg.evaluate("__topo.view")
    import math
    dk = math.hypot((v["lat"] - VENICE["latitude"]) * 111.32, (v["lon"] - VENICE["longitude"]) * 111.32 * math.cos(math.radians(34)))
    check("UX: Locate me centres on the fix at 5-10 km across", abs(me["lat"] - VENICE["latitude"]) < 1e-6 and 5 <= v["km"] <= 10 and dk < .2, (me, v, round(dk, 3)))
    sx, sy = pg.evaluate(f"__topo.screenOfLatLon({VENICE['latitude']}, {VENICE['longitude']})")
    px = pg.evaluate(f"""(() => {{ const c = document.createElement('canvas'), m = document.getElementById('map'); c.width = m.width; c.height = m.height; const x = c.getContext('2d'); x.drawImage(m, 0, 0);
        const r = m.getBoundingClientRect(), k = m.width / r.width, d = x.getImageData(Math.round(({sx} - r.left) * k), Math.round(({sy} - r.top) * k), 1, 1).data; return [d[0], d[1], d[2]]; }})()""")
    check("UX: a blue 'you' dot is drawn at the fix", px[2] > 200 and px[0] < 90, px)
    near = pg.evaluate("__topo.near.map(r => [r.id, r.km])")
    best = pg.evaluate(f"""(() => {{ let b = null; const R = 6371.0088, t = Math.PI / 180, me = {{lat: {VENICE['latitude']}, lon: {VENICE['longitude']}}};
        for (const n of __topo.graph.nodes.values()) {{ if (!n.infra || n.net === 'nwr') continue; const h = Math.sin((n.lat - me.lat) * t / 2) ** 2 + Math.cos(me.lat * t) * Math.cos(n.lat * t) * Math.sin((n.lon - me.lon) * t / 2) ** 2;
          const d = 2 * R * Math.asin(Math.sqrt(h)); if (!b || d < b[1]) b = [n.id, d]; }} return b; }})()""")
    check("UX: Near list is sorted by distance from you and starts with the nearest resource", len(near) >= 10 and all(near[i][1] <= near[i + 1][1] for i in range(len(near) - 1)) and near[0][0] == best[0], (near[:3], best))
    txt = pg.inner_text("#pane-near")
    check("UX: Near rows show type, best-link grade, hour-rounded last seen and distance", "Nearest to you" in txt and " mi" in txt and ("h ago" in txt or "within the hour" in txt or "days ago" in txt) and any(t in txt for t in ("reported", "plausible", "inferred", "no links")), txt[:200])
    stored = pg.evaluate("JSON.stringify(Object.fromEntries(Object.entries(localStorage)))")
    later = reqs[before:]
    check("UX: the fix is never stored, sent or put in a URL", "33.988" not in stored and "118.465" not in stored and not any(urlparse(u).netloc != host for u in later)
          and not any("33.98" in u or "118.46" in u for u in later) and "33.98" not in pg.url, (stored, later[:5]))
    pg.wait_for_timeout(600)
    check("UX: locating writes no saved view (the fix never reaches storage)", pg.evaluate("localStorage.getItem(__topo.VIEW_KEY)") == saved_before, saved_before)
    shot(pg, "ux-located.png")

    # tap a resource node: enlarged, gentle capped zoom, info blip; tap empty map shrinks it back
    mx, my, mw, mh = map_xy(pg)
    pg.evaluate("__topo.setView({lat: __topo.view.lat, lon: __topo.view.lon, km: 14})")
    pg.wait_for_timeout(300)
    n = pg.evaluate(f"__topo.clusters.filter(c => c.count === 1 && __topo.graph.nodes.get(c.ids[0]).infra && c.x > 60 && c.x < {mw - 60} && c.y > 90 && c.y < {mh - 120})[0]")
    pg.touchscreen.tap(mx + n["x"], my + n["y"])
    pg.wait_for_timeout(120)
    mid = pg.evaluate("__topo.grow")
    settle(pg)
    st = pg.evaluate("({id: __topo.sel && __topo.sel.id, km: __topo.view.km, grow: __topo.grow, lat: __topo.view.lat, lon: __topo.view.lon})")
    node = pg.evaluate(f"(() => {{ const n = __topo.graph.nodes.get({json.dumps(n['ids'][0])}); return {{lat: n.lat, lon: n.lon}}; }})()")
    blip = pg.inner_text("#blip") if pg.is_visible("#blip") else ""
    check("UX: tapping a node enlarges it (animated) and zooms one capped step toward it", st["id"] == n["ids"][0] and 0 < mid < .99 and st["grow"] > .95 and abs(st["km"] - 7) < .3
          and abs(st["lat"] - node["lat"]) < 1e-3 and abs(st["lon"] - node["lon"]) < 1e-3, (st, mid))
    check("UX: the blip shows type, best link grade, link count, hour-rounded last seen and distance from you",
          all(k in blip for k in ("Best link", "link", "Last seen", "from you")) and any(t in blip for t in ("MeshCore", "Meshtastic", "APRS", "NOAA")), blip.replace("\n", " | "))
    bb = pg.evaluate("(() => { const b = document.getElementById('blip').getBoundingClientRect(), m = document.getElementById('map').getBoundingClientRect(); return [b.left - m.left, b.top - m.top, b.width, b.height, m.width, m.height]; })()")
    check("UX: the blip sits inside the map", bb[0] >= 0 and bb[1] >= 0 and bb[0] + bb[2] <= bb[4] + 1 and bb[1] + bb[3] <= bb[5] + 1, bb)
    shot(pg, "ux-selected.png")
    km_sel = st["km"]
    tx, ty = pg.evaluate(f"__topo.screenOf({json.dumps(n['ids'][0])})")
    pg.touchscreen.tap(tx, ty)  # the node is centred now; tapping it again keeps it, never jumps further than the cap
    settle(pg)
    check("UX: a second tap never zooms past the cap", pg.evaluate("__topo.view.km") >= min(km_sel, 6) - .01, pg.evaluate("__topo.view.km"))
    empty = pg.evaluate(f"""(() => {{ for (let y = 120; y < {mh - 120}; y += 17) for (let x = 30; x < {mw - 30}; x += 17)
        if (__topo.clusters.every(c => Math.hypot(c.x - x, c.y - y) > 60) && document.elementFromPoint({mx} + x, {my} + y) === document.getElementById('map')) return [x, y]; return null; }})()""")
    pg.touchscreen.tap(mx + empty[0], my + empty[1])
    settle(pg)
    pg.wait_for_function("__topo.sel === null", timeout=3000)
    check("UX: tapping empty map shrinks the selection back and hides the blip", pg.evaluate("__topo.grow") < .05 and not pg.is_visible("#blip"))

    # Near list: expand, screenshot, tap a row to fly there
    pg.click("#tabs [data-tab=near]")
    pg.wait_for_timeout(300)
    shot(pg, "ux-near-list.png")
    rid = pg.get_attribute("#nearlist .res >> nth=1", "data-id")
    pg.click("#nearlist .res >> nth=1")
    settle(pg)
    st = pg.evaluate(f"(() => {{ const n = __topo.graph.nodes.get({json.dumps(rid)}); return {{sel: __topo.sel && __topo.sel.id, dlat: Math.abs(n.lat - __topo.view.lat), dlon: Math.abs(n.lon - __topo.view.lon), km: __topo.view.km}}; }})()")
    check("UX: tapping a Near row flies to that resource and selects it", st["sel"] == rid and st["dlat"] < 1e-3 and st["dlon"] < 1e-3 and st["km"] <= 3.01, st)

    # zoomed: clusters split, every grade available
    pg.evaluate("__topo.deselect()")
    pg.evaluate("__topo.setView({lat: 34.05, lon: -118.25, km: 60})")
    pg.wait_for_timeout(250)
    a1 = pg.evaluate("({c: __topo.clusters.length, n: __topo.clusters.reduce((s, c) => s + c.count, 0), max: Math.max(...__topo.clusters.map(c => c.count))})")
    pg.evaluate("__topo.setView({lat: 34.05, lon: -118.25, km: 12})")
    pg.wait_for_timeout(250)
    a2 = pg.evaluate("({c: __topo.clusters.length, n: __topo.clusters.reduce((s, c) => s + c.count, 0), max: Math.max(...__topo.clusters.map(c => c.count))})")
    check("UX: zooming in splits bubbles", a2["c"] / max(1, a2["n"]) > a1["c"] / max(1, a1["n"]) and a2["max"] < a1["max"], (a1, a2))
    pg.evaluate("__topo.setView({lat: 34.05, lon: -118.25, km: 3})")
    pg.wait_for_timeout(250)
    check("UX: close in, nodes are drawn individually and weak hypotheses may appear", not pg.evaluate("__topo.clustered") and all(c["count"] == 1 for c in pg.evaluate("__topo.clusters")))
    pg.evaluate("__topo.setView({lat: 34.05, lon: -118.25, km: 12})")
    pg.wait_for_timeout(250)
    shot(pg, "ux-zoomed.png")

    # saved view: written only after the user moves the map, rounded, restored on reload
    cdp = ctx.new_cdp_session(pg)
    tp = lambda kind, pts: cdp.send("Input.dispatchTouchEvent", {"type": kind, "touchPoints": [{"x": x, "y": y, "id": i} for i, (x, y) in enumerate(pts)]})
    tp("touchStart", [(200, 400)])
    for k in range(1, 8):
        tp("touchMove", [(200 - 12 * k, 400 + 5 * k)])
    tp("touchEnd", [])
    pg.wait_for_timeout(700)
    saved = pg.evaluate("localStorage.getItem(__topo.VIEW_KEY)")
    sv = json.loads(saved or "{}")
    check("UX: after a pan the view (only) is saved, rounded to ~1 km", saved and set(sv) == {"lat", "lon", "km"} and round(sv["lat"], 2) == sv["lat"] and round(sv["lon"], 2) == sv["lon"], saved)
    pg.reload()
    pg.wait_for_function("document.body.dataset.ready === '1'", timeout=20000)
    v = pg.evaluate("__topo.view")
    check("UX: reopening restores the last view and forgets the fix", pg.evaluate("document.body.dataset.view") == "saved" and abs(v["lat"] - sv["lat"]) < 1e-9 and abs(v["km"] - sv["km"]) < 1e-9 and pg.evaluate("__topo.me") is None, (v, sv))
    ctx.close()

    # ---- denied: fall back to the offline place / ZIP search ----
    ctx, pg, reqs, errs2 = page()
    ctx.clear_permissions()
    before = len(reqs)
    pg.click("#locate")
    pg.wait_for_function("document.getElementById('pane-find').classList.contains('on')", timeout=15000)
    check("UX: denied location falls back to place/ZIP search", "Type a place or ZIP" in pg.inner_text("#locmsg") and pg.evaluate("__topo.me") is None, pg.inner_text("#locmsg"))
    pg.fill("#q", "90291")
    pg.wait_for_timeout(150)
    first = pg.inner_text("#findres .res >> nth=0")
    check("UX: ZIP search runs offline from the bundled list", first.startswith("90291 · Venice"), first)
    shot(pg, "ux-denied-search.png")
    pg.press("#q", "Enter")
    settle(pg)
    st = pg.evaluate("({ref: __topo.ref, v: __topo.view})")
    check("UX: picking a ZIP centres there and the Near list measures from it", st["ref"]["kind"] == "place" and abs(st["v"]["lat"] - 33.9934) < .01 and abs(st["v"]["km"] - 10) < .01 and "Nearest to 90291" in pg.inner_text("#nearref"), st)
    pg.click("#tabs [data-tab=find]")
    pg.fill("#q", "santa mon")
    pg.wait_for_timeout(150)
    check("UX: place-name search finds Santa Monica", pg.inner_text("#findres .res >> nth=0").startswith("Santa Monica"))
    check("UX: search sends nothing off the page's origin", not any(urlparse(u).netloc != host for u in reqs[before:]) and not any("90291" in u or "santa" in u.lower() for u in reqs[before:]), reqs[before:][:5])
    ctx.close()

    # ---- unavailable: no geolocation API at all ----
    ctx = b.new_context(**PHONE)
    ctx.add_init_script("Object.defineProperty(Navigator.prototype, 'geolocation', {get: () => undefined, configurable: true});")
    pg = ctx.new_page()
    pg.goto(url)
    pg.wait_for_function("document.body.dataset.ready === '1'", timeout=20000)
    pg.click("#locate")
    pg.wait_for_timeout(300)
    check("UX: no geolocation API falls back to search", pg.evaluate("document.getElementById('pane-find').classList.contains('on')") and "no location" in pg.inner_text("#locmsg"), pg.inner_text("#locmsg"))
    ctx.close()
    check("UX: no page errors in the UX runs", not errs and not errs2, errs + errs2)
    b.close()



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
        check("one-finger drag pans the map", abs(v1["lon"] - v0["lon"]) > 1e-3, (v0, v1))
        touch("touchStart", [(180, 300), (220, 340)])
        for k in range(1, 9):
            touch("touchMove", [(180 - 8 * k, 300 - 8 * k), (220 + 8 * k, 340 + 8 * k)])
        touch("touchEnd", [])
        pg.wait_for_timeout(150)
        v2 = pg.evaluate("__topo.view")
        check("two-finger pinch zooms in", v2["km"] < v1["km"] / 1.5, (v1, v2))
        s0 = pg.evaluate("__topo.view.km")
        pg.click("#plus")
        check("zoom buttons work", pg.evaluate("__topo.view.km") < s0 / 1.4)
        pg.click("#reset")
        pg.wait_for_timeout(600)

        # tap a node that has reported evidence, then route along a reported hop
        pair = pg.evaluate("""(() => { const e = __topo.graph.edges.find(x => x.state.grade === 'reported' && !x.directed &&
            __topo.graph.nodes.get(x.a).infra && __topo.graph.nodes.get(x.b).infra && x.km > 3); return [e.a, e.b]; })()""")
        pg.evaluate(f"__topo.focus({json.dumps(pair[0])}, 2)")
        pg.wait_for_timeout(200)
        x, y = pg.evaluate(f"__topo.screenOf({json.dumps(pair[0])})")
        pg.touchscreen.tap(x, y)
        pg.wait_for_timeout(600)
        sel = pg.evaluate("__topo.selected && __topo.selected.id")
        check("tapping a node selects it and shows details", sel == pair[0] and "Edges:" in pg.inner_text("#detail"), (sel, pair[0]))
        pg.click("#blipmore")
        pg.click("#routeFrom")
        pg.evaluate(f"__topo.focus({json.dumps(pair[1])}, 2)")
        pg.wait_for_timeout(200)
        x, y = pg.evaluate(f"__topo.screenOf({json.dumps(pair[1])})")
        pg.touchscreen.tap(x, y)
        pg.wait_for_timeout(600)
        pg.click("#routeTo")
        pg.wait_for_timeout(150)
        rt = pg.inner_text("#route")
        check("route between two nodes is labeled ESTIMATE (no hop observed)", rt.startswith("ESTIMATE") and "not a working route" in rt, rt[:160])
        pg.evaluate(f"__topo.focus({json.dumps(pair[0])}, 7)")
        pg.wait_for_timeout(150)
        shot("02-node-route-zoomed.png")
        pg.click("#reset")
        pg.wait_for_timeout(600)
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
        ux_tests(p, url, a.shots, check)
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
