#!/usr/bin/env python3
"""Headless Chromium phone check (390x844) of the live meshview paths layer and the radio band row.

Serves the Canoe repo on 127.0.0.1 (never 0.0.0.0). The published live file
(raw.githubusercontent.com/abbotkinney/hark-lweb/topology-live-data/paths-live.json) is answered from
a LOCAL copy of a real file committed by the topology-live workflow (--live; default: the bundled
stateless/socal/paths-live.json), so the check is deterministic and needs no network. Checks:
  1. default view: header badge "Live · N min ago", live lines drawn, no packets in the radio list
     (no synthetic demo path), Paths tab lists real traceroutes;
  2. tapping a real path shows its hop-by-hop list with SNR and draws it;
  3. a fixture want_config stream (radio/band_vectors.json, official Meshtastic protobufs) fed through
     the page's receive path shows the band (US · LONG_TURBO · slot 14 · 908.750 MHz); a radio on a
     preset/frequency the live traffic does not use gets the plain note naming the live presets;
  4. when the live file cannot be fetched the bundled copy is used and labelled.
No request leaves 127.0.0.1 except the routed live-file URL. No radio is involved; nothing is sent.

Usage: python stateless/socal/checks/test_topology_live.py --canoe . [--live paths-live.json] --out R.json --shots DIR
"""
import argparse, functools, http.server, json, os, sys, threading
from playwright.sync_api import sync_playwright

LIVE_URL = "https://raw.githubusercontent.com/abbotkinney/hark-lweb/topology-live-data/paths-live.json"


def serve(root):
    class Quiet(http.server.SimpleHTTPRequestHandler):
        def log_message(self, *a): pass
    srv = http.server.ThreadingHTTPServer(("127.0.0.1", 0), functools.partial(Quiet, directory=root))
    threading.Thread(target=srv.serve_forever, daemon=True).start()
    return srv


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--canoe", default=".")
    ap.add_argument("--live", default=None)
    ap.add_argument("--out", default="live-results.json")
    ap.add_argument("--shots", default=".")
    ap.add_argument("--prefix", default="v3live-")
    a = ap.parse_args()
    root = os.path.abspath(a.canoe)
    os.makedirs(a.shots, exist_ok=True)
    live_path = a.live or os.path.join(root, "stateless/socal/paths-live.json")
    live_body = open(live_path, "rb").read()
    live_doc = json.loads(live_body)
    BV = json.load(open(os.path.join(root, "stateless/radio/band_vectors.json")))
    srv = serve(root)
    url = f"http://127.0.0.1:{srv.server_address[1]}/stateless/socal/index.html"
    shot = lambda pg, n: pg.screenshot(path=os.path.join(a.shots, a.prefix + n + ".png"))
    res, errs, offhost, mode = {"live_file": os.path.basename(live_path), "live_checked_at": live_doc["checked_at"]}, [], [], {"live": "ok"}
    with sync_playwright() as p:
        b = p.chromium.launch()
        ctx = b.new_context(viewport={"width": 390, "height": 844}, device_scale_factor=2, is_mobile=True, has_touch=True, service_workers="block")
        # pin the page clock 6 minutes after the file's check so the badge is deterministic
        ctx.add_init_script(f"(() => {{ const T = {live_doc['checked_at'] * 1000 + 6 * 60000}, D = Date; const off = T - D.now(); "
                            "class FD extends D { constructor(...x) { super(...(x.length ? x : [D.now() + off])); } static now() { return D.now() + off; } }; window.Date = FD; })();")

        def live_route(r):
            if mode["live"] == "ok":
                r.fulfill(status=200, body=live_body, headers={"content-type": "application/json", "access-control-allow-origin": "*"})
            else:
                r.abort("internetdisconnected")
        ctx.route(LIVE_URL, live_route)
        pg = ctx.new_page()
        pg.on("pageerror", lambda e: errs.append("pageerror: " + str(e)))
        pg.on("console", lambda m: m.type == "error" and mode["live"] == "ok" and errs.append("console: " + m.text))
        pg.on("request", lambda r: (not r.url.startswith("http://127.0.0.1:") and not r.url.startswith(("blob:", "data:")) and r.url != LIVE_URL) and offhost.append(r.url))

        # 1. default view
        pg.goto(url)
        pg.wait_for_function("document.body.dataset.ready === '1' && document.body.dataset.live", timeout=30000)
        pg.wait_for_timeout(600)
        res["live_from"] = pg.evaluate("document.body.dataset.live")
        res["badge"] = pg.inner_text("#lvpill")
        res["badge_class"] = pg.get_attribute("#lvpill", "class")
        res["live_lines_drawn"] = pg.evaluate("__topo.liveDrawn")
        res["radio_packets_default"] = pg.evaluate("__topo.packets.length")
        res["picked_default"] = pg.evaluate("!!__topo.picked || !!__topo.livePick")
        shot(pg, "01-default")
        # 2. Paths tab: newest real traceroutes; tap a multi-hop complete one
        pg.click("#tabs [data-tab=paths]")
        pg.wait_for_timeout(300)
        res["live_list_rows"] = pg.locator("#livelist [data-live]").count()
        res["live_meta"] = pg.inner_text("#livemeta")
        res["first_row"] = pg.inner_text("#livelist [data-live='0']")
        shot(pg, "02-paths-list")
        idx = pg.evaluate("__topo.liveDoc.paths.findIndex(p => p.complete && p.hops.length >= 4 && p.hops.filter(h => h.known).length === p.hops.length)")
        if idx < 0 or idx >= 40:
            idx = 0
        pg.click(f"#livelist [data-live='{idx}']")
        pg.wait_for_timeout(900)
        res["picked_index"] = idx
        res["picked_title"] = pg.evaluate("(() => { const p = __topo.livePick; return p.hops.map(h => h.name).join(' > '); })()")
        res["hop_rows"] = pg.locator("#livehops tbody tr").count()
        res["hop_rows_expected"] = pg.evaluate("__topo.livePick.hops.length")
        res["hop_table"] = pg.inner_text("#livehops")
        res["record_verified"] = "Path record verified" in pg.inner_text("#livepathview")
        shot(pg, "03-path-hops")
        pg.click("#grab"); pg.wait_for_timeout(500)
        shot(pg, "04-path-map")
        # 3. band from a fixture want_config stream (US LongTurbo default) -> matches live traffic
        for h in BV["streams"]["us_longturbo_default"]["stream"]:
            pg.evaluate("([h]) => __topo.ingest('meshtastic', h)", [h])
        pg.click("#tabs [data-tab=paths]"); pg.click("#tabs [data-tab=paths]") if "full" not in (pg.get_attribute("#sheet", "class") or "") else None
        pg.wait_for_timeout(300)
        res["band_longturbo"] = pg.inner_text("#bandline")
        res["band_note_longturbo"] = pg.evaluate("__topo.bandNote")
        pg.locator("#bandline").scroll_into_view_if_needed()
        shot(pg, "05-band-longturbo")
        # a heard packet after the band is known is tagged with it
        P = json.load(open(os.path.join(root, "stateless/radio/path_vectors.json")))
        pg.evaluate("([h]) => __topo.ingest('meshtastic', h)", [P["meshtastic"]["fromradio"]["relayed_3hop"]])
        res["heard_band_tag"] = pg.evaluate("__topo.packets[0] && __topo.packets[0].band")
        # private channel name -> different slot -> plain note naming the live presets
        for h in BV["streams"]["us_longfast_private_name"]["stream"]:
            pg.evaluate("([h]) => __topo.ingest('meshtastic', h)", [h])
        pg.wait_for_timeout(300)
        res["band_private"] = pg.inner_text("#bandline")
        res["band_note_private"] = pg.evaluate("__topo.bandNote")
        pg.locator("#bandnote").scroll_into_view_if_needed()
        shot(pg, "06-band-mismatch-note")
        # 4. offline fallback: live file unreachable -> bundled copy, labelled
        mode["live"] = "down"
        pg.reload()
        pg.wait_for_function("document.body.dataset.ready === '1' && document.body.dataset.live", timeout=30000)
        pg.wait_for_timeout(500)
        res["fallback_from"] = pg.evaluate("document.body.dataset.live")
        res["fallback_badge"] = pg.inner_text("#lvpill")
        pg.click("#tabs [data-tab=paths]"); pg.wait_for_timeout(300)
        res["fallback_meta"] = pg.inner_text("#livemeta")
        shot(pg, "07-fallback-bundled")
        b.close()
    srv.shutdown()
    res["errors"] = errs
    res["offhost_requests"] = offhost
    checks = {
        "live file loaded from the published URL": res["live_from"] == "remote",
        "header badge Live · N min ago": res["badge"].startswith("Live · ") and res["badge"].endswith("min ago") and res["badge_class"] == "live",
        "real live lines drawn": res["live_lines_drawn"] > 0,
        "no synthetic/demo path in default view": res["radio_packets_default"] == 0 and not res["picked_default"],
        "Paths tab lists real traceroutes": res["live_list_rows"] >= 10,
        "hop-by-hop list renders": res["hop_rows"] == res["hop_rows_expected"] and res["hop_rows"] >= 2 and "dB" in res["hop_table"],
        "path record verified on page": res["record_verified"],
        "band LongTurbo slot 14 908.750 MHz": "US · LONG_TURBO · slot 14 · 908.750 MHz" in res["band_longturbo"] and "0x1E ISM_US915_LORA" in res["band_longturbo"],
        "no mismatch note when on a live preset": res["band_note_longturbo"] is None,
        "heard packet tagged with band": bool(res["heard_band_tag"]) and res["heard_band_tag"].get("mhz") == 908.75 and res["heard_band_tag"].get("carrier_id") == 30,
        "mismatch note names live presets": bool(res["band_note_private"]) and "LongTurbo" in res["band_note_private"] and "LongFast" in res["band_note_private"] and "905.125 MHz" in res["band_private"],
        "bundled fallback labelled": res["fallback_from"] == "bundled" and res["fallback_badge"].startswith("Bundled") and "Offline" in res["fallback_meta"],
        "no page errors": not errs,
        "no other off-host requests": not offhost,
    }
    res["checks"] = checks
    json.dump(res, open(a.out, "w"), indent=1)
    for k, v in checks.items():
        print(("PASS " if v else "FAIL ") + k)
    print(f"{sum(checks.values())}/{len(checks)} passed")
    return 0 if all(checks.values()) else 1


if __name__ == "__main__":
    sys.exit(main())
