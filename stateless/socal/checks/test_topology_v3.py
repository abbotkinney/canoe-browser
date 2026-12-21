#!/usr/bin/env python3
"""Headless Chromium phone check (390x844) of topology v3 interop.

Serves the Canoe repo on 127.0.0.1 (never 0.0.0.0) and checks: Canoe opens the map (tile and
Go bar @socal), lweb:// node / Space / path addresses resolve through Canoe's Go bar, synthetic
MeshCore and Meshtastic frames (radio/path_vectors.json, real formats) fed through the page's
receive path draw observed edges, the per-packet path view lists hops, and GeoJSON export
downloads. Also asserts the page made no request off 127.0.0.1. No radio is involved.

Usage: python stateless/socal/checks/test_topology_v3.py --canoe . --out v3-results.json --shots DIR
Needs: pip install playwright && python -m playwright install chromium
"""
import argparse, functools, http.server, json, os, sys, threading
from playwright.sync_api import sync_playwright


def serve(root):
    class Quiet(http.server.SimpleHTTPRequestHandler):
        def log_message(self, *a): pass
    srv = http.server.ThreadingHTTPServer(("127.0.0.1", 0), functools.partial(Quiet, directory=root))
    threading.Thread(target=srv.serve_forever, daemon=True).start()
    return srv


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--canoe", default=".")
    ap.add_argument("--out", default="v3-results.json")
    ap.add_argument("--shots", default=".")
    a = ap.parse_args()
    root = os.path.abspath(a.canoe)
    os.makedirs(a.shots, exist_ok=True)
    V = json.load(open(os.path.join(root, "stateless/radio/path_vectors.json")))
    srv = serve(root)
    base = f"http://127.0.0.1:{srv.server_address[1]}/stateless/"
    res, errs, offhost = {}, [], []
    with sync_playwright() as p:
        b = p.chromium.launch()
        ctx = b.new_context(viewport={"width": 390, "height": 844}, device_scale_factor=2, is_mobile=True, has_touch=True, accept_downloads=True,
                            service_workers="block")
        # v3-live: the map also GETs the published live-paths file; serve the bundled real copy for it
        live_url = "https://raw.githubusercontent.com/abbotkinney/hark-lweb/topology-live-data/paths-live.json"
        live_body = open(os.path.join(root, "stateless/socal/paths-live.json"), "rb").read()
        ctx.route(live_url, lambda r: r.fulfill(status=200, body=live_body, headers={"content-type": "application/json", "access-control-allow-origin": "*"}))
        pg = ctx.new_page()
        pg.on("pageerror", lambda e: errs.append("pageerror: " + str(e)))
        pg.on("console", lambda m: m.type == "error" and errs.append("console: " + m.text))
        pg.on("request", lambda r: (not r.url.startswith("http://127.0.0.1:") and not r.url.startswith(("blob:", "data:")) and r.url != live_url) and offhost.append(r.url))

        def shell():
            pg.goto(base + "index.html")
            pg.wait_for_function("window.CanoeLWeb && CanoeLWeb.getStatus().verified", timeout=15000)

        def go(addr):
            shell()
            pg.fill("#address", addr)
            with pg.expect_navigation(timeout=15000):
                pg.click("#nav button")
            pg.wait_for_function("document.body.dataset.ready === '1'", timeout=25000)
            pg.wait_for_timeout(700)

        # 1. Canoe shell: tile + Go bar address
        shell()
        res["map_tile"] = pg.locator("#map-tile").get_attribute("href")
        res["map_address_shown"] = pg.locator("#map-address").inner_text()
        pg.fill("#address", "lweb://8e59da20/n/mc/ec05915e97aa56c8")
        pg.locator("#map-tile").scroll_into_view_if_needed()
        pg.evaluate("window.scrollBy(0, 120)")
        pg.screenshot(path=os.path.join(a.shots, "v3-canoe-map-tile.png"))
        # 2. @socal opens the map inside Canoe
        go("@socal")
        res["socal_url"] = pg.url.split("/stateless/")[1]
        # 3. node address
        go("lweb://8e59da20/n/mc/ec05915e97aa56c8")
        res["node_url"] = pg.url.split("/stateless/")[1]
        res["node_selected"] = pg.evaluate("__topo.selected && __topo.selected.id")
        res["node_blip_has_address"] = "lweb://8e59da20/n/mc/ec05915e97aa56c8" in pg.locator("#blip").inner_text()
        # 4. Space address
        go("lweb://8e59da20/s/canoe-vm")
        res["space_tab_on"] = pg.evaluate("document.getElementById('pane-spaces').classList.contains('on')")
        res["space_highlighted"] = pg.evaluate("!!document.querySelector('[data-slug=\"canoe-vm\"].on')")
        # 5. receive path: synthetic frames through the page's own listener feed
        pg.goto(base + "socal/index.html")
        pg.wait_for_function("document.body.dataset.ready === '1'", timeout=25000)
        mc, mt = V["meshcore"]["pushes"], V["meshtastic"]["fromradio"]
        fed = []
        for k in ["rx_advert", "rx_grp", "channel_data"]:
            fed.append(pg.evaluate("([h]) => __topo.ingest('meshcore', h)", [mc[k]["frame"]]))
        for k in ["relayed_1hop", "traceroute_response", "lweb_private"]:
            fed.append(pg.evaluate("([h]) => __topo.ingest('meshtastic', h)", [mt[k]]))
        res["fed"] = fed
        res["packets"] = pg.evaluate("__topo.packets.map(p => p.kind)")
        res["observed_edges"] = pg.evaluate("__topo.observedEdges.map(e => e.a + '|' + e.b + ' x' + e.count)")
        pg.evaluate("__topo.setView({lat: 33.988, lon: -118.452, km: 3.8})")
        pg.wait_for_timeout(700)
        res["edge_grades_drawn"] = pg.evaluate("__topo.edgeGrades")
        res["observed_chip"] = pg.evaluate("[...document.querySelectorAll('#gradechips .chip')].map(c => c.textContent).find(t => t.startsWith('observed'))")
        pg.screenshot(path=os.path.join(a.shots, "v3-observed-edges.png"))
        # 6. per-packet path view: tap the advert packet
        pg.click("#tabs [data-tab='paths']")
        pg.wait_for_timeout(300)
        pg.locator("#pktlist .pkt", has_text="mc-advert").first.tap()
        pg.wait_for_timeout(900)
        res["hop_rows"] = pg.evaluate("[...document.querySelectorAll('#hoptable tbody tr')].map(r => r.innerText.replace(/\\s+/g, ' ').trim())")
        res["picked"] = pg.evaluate("__topo.picked && __topo.picked.kind")
        res["path_address"] = pg.locator("#pathaddr").inner_text()
        pg.screenshot(path=os.path.join(a.shots, "v3-path-view.png"))
        # 7. GeoJSON export downloads
        with pg.expect_download(timeout=10000) as dl:
            pg.click("#exportgeo")
        d = dl.value
        gpath = os.path.join(a.shots, "v3-export.geojson")
        d.save_as(gpath)
        gj = json.load(open(gpath))
        kinds = {}
        for f in gj["features"]:
            k = f["properties"]["lweb_kind"]; kinds[k] = kinds.get(k, 0) + 1
        res["geojson"] = {"filename": d.suggested_filename, "bytes": os.path.getsize(gpath), "schema": gj["lweb"]["schema"], "kinds": kinds}
        os.remove(gpath)
        # 8. the path record's lweb:// address resolves through Canoe's Go bar
        go(res["path_address"])
        res["path_link_picked"] = pg.evaluate("__topo.picked && __topo.picked.kind")
        res["path_link_hops"] = pg.evaluate("document.querySelectorAll('#hoptable tbody tr').length")
        b.close()
    srv.shutdown()
    res["errors"] = errs
    res["offhost_requests"] = offhost
    checks = {
        "tile opens map": res["map_tile"] == "./socal/index.html",
        "Canoe shows map address": res["map_address_shown"] == "lweb://8e59da20",
        "@socal opens map": res["socal_url"].startswith("socal/index.html"),
        "node address selects node": res["node_selected"] == "mc:ec05915e97aa56c8" and res["node_blip_has_address"],
        "space address opens Spaces": res["space_tab_on"] and res["space_highlighted"],
        "observed edges ingested": len(res["observed_edges"]) >= 6,
        "observed edge drawn": "observed" in res["edge_grades_drawn"],
        "path view lists hops": len(res["hop_rows"]) == 5 and res["picked"] == "mc-advert",
        "geojson downloads": res["geojson"]["kinds"].get("observed-edge", 0) >= 6 and res["geojson"]["kinds"].get("path-record", 0) >= 6,
        "path address resolves": res["path_link_picked"] == "link" and res["path_link_hops"] == 5,
        "no page errors": not errs,
        "no off-host requests": not offhost,
    }
    res["checks"] = checks
    json.dump(res, open(a.out, "w"), indent=1)
    print(json.dumps(res, indent=1))
    failed = [k for k, v in checks.items() if not v]
    print(("FAILED: " + ", ".join(failed)) if failed else f"PASS {len(checks)}/{len(checks)}")
    sys.exit(1 if failed else 0)


if __name__ == "__main__":
    main()
