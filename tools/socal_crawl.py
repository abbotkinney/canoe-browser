#!/usr/bin/env python3
"""SoCal topology crawl v2: an evidence-graded, dated snapshot of public radio networks.

Receive-only. Nothing here transmits, joins a mesh, or sends anything to a third-party node.
It reads what public maps and feeds already publish, and writes one JSON snapshot.

Canonical copy: abbotkinney/hark-lweb, branch topology-v2, topology/socal_crawl.py.
Canoe keeps an identical copy at tools/socal_crawl.py (canoe-browser feature/topology-v2).

Sources (each one fetched, timestamped and reported separately in "sources"):
  meshtastic  https://meshmap.net/nodes.json                 MQTT map reports (positions, roles, seenBy)
  meshview    https://meshview.socalmesh.org/api/nodes|edges SoCal Mesh's meshview: positions plus
                                                             traceroute and neighbor-info hops
  meshcore    https://map.meshcore.io/api/v1/nodes            adverts uploaded to the MeshCore map
  aprs        APRS-IS read-only (pass -1), needs the operator's own callsign; fixed stations only
  nwr         NOAA Weather Radio transmitters (FCC antenna sites), broadcast only, never linked
A source that fails or is skipped is carried over from --previous with its OLD timestamp and
status "carried", so the page can say exactly how old each part of the map is.

Edge evidence grades (strongest first). A grade comes from evidence, never from being drawn:
  observed   heard directly by one of OUR receivers. The public crawl has none; reserved for the
             live layer and a future own-receiver feed.
  reported   a third party publishes the hop: meshview traceroute / neighbor-info, or an APRS-IS
             iGate that says it heard the station on RF (qAR/qAO).
  overlay    an MNP Overlay v3 / mailbox link between OUR nodes. Live only (band router), never
             in a public snapshot.
  plausible  same network and radio settings (both published), inside a terrain-free link budget
             (log-distance path loss, 10 dB fade margin) and inside the radio horizon for assumed
             antenna heights. A hypothesis, not a measurement.
  inferred   weaker hypotheses: the link budget closes but one end's radio preset is assumed, or a
             Meshtastic MQTT gateway reported hearing the node (hop count unknown).
plausible/inferred pairs are thinned to a relative-neighbourhood graph (an edge a-b is dropped when
some node c of at least the same class is closer to both a and b); the full counts are kept in
"counts". This replaces v1's "5 nearest per node".

Privacy: personal devices (Meshtastic clients incl. CLIENT_BASE, MeshCore companions/sensors) get a
per-crawl salted id (not stable across snapshots), no name, position rounded to 0.01 deg (~1 km) and
last-seen rounded down to the hour. Moving APRS stations are dropped. Only an allow-listed set of
fields is written; nothing Find My / Apple related is ever read or stored.
"""
from __future__ import annotations

import argparse
import datetime
import hashlib
import hmac
import json
import math
import os
import re
import socket
import sys
import time
import urllib.request

SCHEMA = "lweb.topology.snapshot/2"
BBOX = (32.5, 35.8, -121.0, -114.1)          # lat_min, lat_max, lon_min, lon_max
MAX_AGE_DAYS = 14
GRADES = ["observed", "reported", "overlay", "plausible", "inferred"]
NODE_FIELDS = ("id", "net", "infra", "name", "kind", "lat", "lon", "precision_km", "radio",
               "radio_assumed", "seen", "sources")
EDGE_FIELDS = ("a", "b", "grade", "kind", "km", "seen", "directed", "margin_db", "source")
UA = "LWeb-topology-crawl/2.0 (receive-only public map; +https://github.com/abbotkinney/hark-lweb)"

URLS = {
    "meshtastic": "https://meshmap.net/nodes.json",
    "meshview_nodes": "https://meshview.socalmesh.org/api/nodes",
    "meshview_edges": "https://meshview.socalmesh.org/api/edges",
    "meshcore": "https://map.meshcore.io/api/v1/nodes",
}


def inside(la, lo):
    return BBOX[0] <= la <= BBOX[1] and BBOX[2] <= lo <= BBOX[3]


def km(a, b):
    R = 6371.0
    p1, p2 = math.radians(a[0]), math.radians(b[0])
    dp, dl = p2 - p1, math.radians(b[1] - a[1])
    h = math.sin(dp / 2) ** 2 + math.cos(p1) * math.cos(p2) * math.sin(dl / 2) ** 2
    return 2 * R * math.asin(math.sqrt(min(1.0, h)))


def iso(ts):
    return datetime.datetime.fromtimestamp(ts, datetime.timezone.utc).isoformat(timespec="seconds")


def get_json(url, timeout=120):
    req = urllib.request.Request(url, headers={"User-Agent": UA, "Accept": "application/json"})
    with urllib.request.urlopen(req, timeout=timeout) as r:
        return json.load(r)


# ------------------------------------------------------------------ radio model (terrain-free)
MESHTASTIC_PRESETS = {  # US 915 MHz: (SF, BW kHz)
    "LONG_FAST": (11, 250), "LONG_SLOW": (12, 125), "LONG_MODERATE": (11, 125), "LONG_TURBO": (11, 500),
    "VERY_LONG_SLOW": (12, 62.5), "MEDIUM_SLOW": (10, 250), "MEDIUM_FAST": (9, 250),
    "SHORT_SLOW": (8, 250), "SHORT_FAST": (7, 250), "SHORT_TURBO": (7, 500),
}
SNR_LIMIT = {6: -5.0, 7: -7.5, 8: -10.0, 9: -12.5, 10: -15.0, 11: -17.5, 12: -20.0}
NOISE_FIGURE_DB, FADE_MARGIN_DB = 6.0, 10.0
TX_DBM = {"lora": 20.0, "aprs": 44.0}                      # 100 mW LoRa; 25 W VHF digipeater
GAIN_DBI = {True: 5.0, False: 2.0}                          # infrastructure vs personal antenna
HEIGHT_M = {True: 15.0, False: 2.0}                         # assumed antenna height above ground
PL_EXP = {(True, True): 2.6, (True, False): 3.0, (False, False): 3.5}
APRS_SENS_DBM = -118.0


def lora_sensitivity(sf, bw_khz):
    return -174.0 + 10 * math.log10(bw_khz * 1000.0) + NOISE_FIGURE_DB + SNR_LIMIT.get(int(sf), -17.5)


def path_loss_db(d_km, f_mhz, n):
    """Log-distance path loss from a 100 m free-space reference. No terrain, no clutter map."""
    d = max(d_km, 0.1)
    pl0 = 32.44 + 20 * math.log10(0.1) + 20 * math.log10(f_mhz)
    return pl0 + 10 * n * math.log10(d / 0.1)


def horizon_km(infra_a, infra_b):
    return 4.12 * (math.sqrt(HEIGHT_M[infra_a]) + math.sqrt(HEIGHT_M[infra_b]))


def link_margin(a, b, d_km):
    """Margin in dB (>= 0: the link budget closes) or None when the radios cannot talk at all."""
    ra, rb = a["_radio"], b["_radio"]
    if ra is None or rb is None or ra["key"] != rb["key"]:
        return None
    if d_km > horizon_km(a["infra"], b["infra"]):
        return None
    n = PL_EXP[tuple(sorted((a["infra"], b["infra"]), reverse=True))]
    eirp = ra["tx"] + GAIN_DBI[a["infra"]]
    rx = eirp + GAIN_DBI[b["infra"]] - path_loss_db(d_km, ra["mhz"], n)
    return rx - ra["sens"] - FADE_MARGIN_DB


def radio_meshtastic(preset):
    sf, bw = MESHTASTIC_PRESETS.get(preset or "LONG_FAST", (11, 250))
    return {"key": f"mt:{preset or 'LONG_FAST'}", "mhz": 906.875, "tx": TX_DBM["lora"],
            "sens": lora_sensitivity(sf, bw)}


def radio_meshcore(p):
    try:
        f, sf, bw = float(p["freq"]), int(p["sf"]), float(p["bw"])
    except (KeyError, TypeError, ValueError):
        return None
    return {"key": f"mc:{f:.3f}/{sf}/{bw:g}", "mhz": f, "tx": TX_DBM["lora"], "sens": lora_sensitivity(sf, bw)}


def radio_aprs():
    return {"key": "aprs:144.390", "mhz": 144.39, "tx": TX_DBM["aprs"], "sens": APRS_SENS_DBM}


# ------------------------------------------------------------------ sources
MT_INFRA = ("ROUTER", "ROUTER_LATE", "REPEATER", "ROUTER_CLIENT")


def mt_node(num, role, la, lo, seen, preset, preset_assumed, hw, src, name):
    role = (role or "CLIENT").upper()
    infra = role in MT_INFRA
    return dict(id=f"mt:{num}", net="meshtastic", infra=infra, name=name if infra else None,
                kind=role.lower(), lat=la, lon=lo, radio=preset or "LONG_FAST",
                radio_assumed=preset_assumed, seen=int(seen), sources=[src],
                _radio=radio_meshtastic(preset), _hw=hw)


def meshtastic(data, now):
    out, heard = {}, []
    for nid, n in data.items():
        la, lo = n.get("latitude"), n.get("longitude")
        if la is None or lo is None:
            continue
        la, lo = la / 1e7, lo / 1e7
        if not inside(la, lo):
            continue
        seen = max([v for v in (n.get("lastMapReport"), n.get("lastPosition"), n.get("lastDeviceMetrics"))
                    if isinstance(v, (int, float))] or [0])
        if now - seen > MAX_AGE_DAYS * 86400:
            continue
        preset = n.get("modemPreset")
        node = mt_node(nid, n.get("role"), la, lo, seen, preset, preset is None, n.get("hwModel"), "meshtastic",
                       n.get("longName") or n.get("shortName") or str(nid))
        out[node["id"]] = node
        for topic, t in (n.get("seenBy") or {}).items():
            m = re.search(r"!([0-9a-f]{8})$", str(topic))
            if m and isinstance(t, (int, float)) and now - t <= MAX_AGE_DAYS * 86400:
                gw = f"mt:{int(m.group(1), 16)}"
                if gw != node["id"]:
                    heard.append((node["id"], gw, int(t)))
    return out, heard


def _channel_preset(ch):
    if not ch:
        return None
    k = re.sub(r"(?<!^)(?=[A-Z])", "_", str(ch)).upper()
    return k if k in MESHTASTIC_PRESETS else None


def meshview(nodes_doc, edges_doc, now):
    out = {}
    for n in (nodes_doc or {}).get("nodes", []):
        num, la, lo = n.get("node_id"), n.get("last_lat"), n.get("last_long")
        if not isinstance(num, int) or la is None or lo is None:
            continue
        la, lo = la / 1e7, lo / 1e7
        seen = (n.get("last_seen_us") or 0) / 1e6
        if not inside(la, lo) or now - seen > MAX_AGE_DAYS * 86400:
            continue
        preset = _channel_preset(n.get("channel"))
        out[f"mt:{num}"] = mt_node(num, n.get("role"), la, lo, seen, preset, True, n.get("hw_model"), "meshview",
                                    n.get("long_name") or n.get("short_name") or n.get("id") or str(num))
    hops = []
    for e in (edges_doc or {}).get("edges", []):
        a, b = e.get("from"), e.get("to")
        if isinstance(a, int) and isinstance(b, int) and a != b:
            hops.append((f"mt:{a}", f"mt:{b}", str(e.get("type") or "hop")))
    return out, hops


def meshcore(data, now):
    out = {}
    kinds = {1: "companion", 2: "repeater", 3: "room server", 4: "sensor"}
    for n in data:
        la, lo = n.get("adv_lat"), n.get("adv_lon")
        if la is None or lo is None or (la == 0 and lo == 0) or not inside(la, lo):
            continue
        try:
            t = datetime.datetime.fromisoformat(str(n.get("last_advert")).replace("Z", "+00:00")).timestamp()
        except ValueError:
            continue
        if now - t > MAX_AGE_DAYS * 86400:
            continue
        kind = kinds.get(n.get("type"), "node")
        infra = kind in ("repeater", "room server")
        p = n.get("params") or {}
        r = radio_meshcore(p)
        out[f"mc:{n['public_key'][:16]}"] = dict(
            id=f"mc:{n['public_key'][:16]}", net="meshcore", infra=infra, name=n.get("adv_name") if infra else None,
            kind=kind, lat=la, lon=lo, radio=f"{p.get('freq')} MHz SF{p.get('sf')} BW{p.get('bw')}",
            radio_assumed=r is None, seen=int(t), sources=["meshcore"], _radio=r)
    return out


POS = re.compile(r"[!=/@](?:\d{6}[hz/])?(\d{2})(\d{2}\.\d{2})([NS])(.)(\d{3})(\d{2}\.\d{2})([EW])(.)")


def aprs_listen(seconds, callsign=None, capture=None):
    """Read-only APRS-IS listen (pass -1). Servers refuse anonymous logins, so it needs the
    operator's own callsign. Returns None when skipped."""
    if capture:
        return open(capture, encoding="latin1").read().splitlines()
    if not callsign:
        return None
    s = socket.create_connection(("rotate.aprs2.net", 14580), timeout=15)
    s.sendall(f"user {callsign} pass -1 vers LWeb-topology 2.0 filter a/35.8/-121.0/32.5/-114.1\r\n".encode())
    s.settimeout(5)
    buf, t0 = b"", time.time()
    while time.time() - t0 < seconds:
        try:
            c = s.recv(65536)
            if not c:
                break
            buf += c
        except socket.timeout:
            pass
    s.close()
    return buf.decode("latin1").splitlines()


def aprs(lines, now):
    st, heard = {}, []
    for line in lines:
        if line.startswith("#") or ">" not in line or ":" not in line:
            continue
        head, body = line.split(":", 1)
        src, path = head.split(">")[0], head.split(">")[1].split(",")
        m = POS.search(body[:40])
        if not m:
            continue
        la = (int(m[1]) + float(m[2]) / 60) * (-1 if m[3] == "S" else 1)
        lo = (int(m[5]) + float(m[6]) / 60) * (-1 if m[7] == "W" else 1)
        if not inside(la, lo):
            continue
        sym = m[8]
        comment = body[m.end():m.end() + 60]
        digi = sym in "#&" or re.search(r"digi|igate", comment, re.I) is not None
        kind = "digipeater/iGate" if digi else {"_": "weather station", "r": "repeater"}.get(sym)
        if kind is None:
            continue                                     # moving or personal stations are left off
        q = [p for p in path if p.startswith("q")]
        if q and q[0] in ("qAR", "qAO") and path.index(q[0]) + 1 < len(path):
            heard.append((f"ap:{src}", f"ap:{path[path.index(q[0]) + 1]}", int(now)))
        st[f"ap:{src}"] = dict(id=f"ap:{src}", net="aprs", infra=True, name=src, kind=kind, lat=la, lon=lo,
                       radio="144.390 MHz APRS", radio_assumed=False, seen=int(now), sources=["aprs"],
                       _radio=radio_aprs())
    return st, heard


NWR = [  # call, site, MHz, watts, lat, lon (FCC antenna locations as listed by radiostation.info, 2026-12-17)
    ("KWO37", "Los Angeles (Mt. Lukens)", 162.550, 300, 34.2254645, -118.0653289),
    ("WNG584", "Avalon (Catalina)", 162.525, 100, 33.3500812, -118.3527839),
    ("WZ2505", "Sandberg", 162.400, 100, 34.7445042, -118.7277675),
    ("WNG659", "El Paso Mtns. (Ridgecrest)", 162.425, 300, 35.4774117, -117.7007067),
    ("KIH34", "Santa Barbara (Broadcast Peak)", 162.400, 330, 34.5253642, -119.9587458),
    ("KIH31", "San Luis Obispo", 162.550, 330, 35.3604305, -120.6558895),
    ("WWG21", "Santa Ana", 162.450, 100, 33.8176362, -117.6359636),
    ("KEC62", "San Diego (Mt. Woodson)", 162.400, 100, 33.0087512, -116.9709635),
    ("WNG637", "San Diego Marine (Mt. Soledad)", 162.425, 100, 32.8382657, -117.2498435),
    ("KIG78", "Coachella (Cactus City)", 162.400, 100, 33.6548878, -115.9878695),
    ("WXM66", "Victorville", 162.500, 100, 34.2321174, -117.2353032),
]
NWR_LIST_DATE = "2026-12-17"


def nwr():
    return {f"nw:{c}": dict(id=f"nw:{c}", net="nwr", infra=True, name=f"{c} {site}", kind="weather radio (broadcast)",
                            lat=la, lon=lo, radio=f"{f:.3f} MHz, {w} W", radio_assumed=False, seen=None,
                            sources=["nwr"], _radio=None) for c, site, f, w, la, lo in NWR}


# ------------------------------------------------------------------ edges
def _edge(a, b, grade, kind, d, seen, source, directed=False, margin=None):
    e = dict(a=a, b=b, grade=grade, kind=kind, km=round(d, 1), seen=int(seen) if seen else None,
             directed=directed, source=source)
    if margin is not None:
        e["margin_db"] = round(margin, 1)
    return e


def hypotheses(nodes):
    """Every pair inside the link budget. Returns {(a,b): edge} plus per-node neighbour lists."""
    from collections import defaultdict
    by = defaultdict(list)
    for n in nodes.values():
        if n.get("_radio"):
            by[n["_radio"]["key"]].append(n)
    pairs, nbr = {}, defaultdict(dict)
    cell = 0.35                                           # degrees; >= max horizon (~32 km)
    for grp in by.values():
        grid = defaultdict(list)
        for n in grp:
            grid[(int(n["lat"] // cell), int(n["lon"] // cell))].append(n)
        for (gx, gy), members in grid.items():
            near = [m for dx in (-1, 0, 1) for dy in (-1, 0, 1) for m in grid.get((gx + dx, gy + dy), ())]
            for a in members:
                for b in near:
                    if a["id"] >= b["id"]:
                        continue
                    d = km((a["lat"], a["lon"]), (b["lat"], b["lon"]))
                    mg = link_margin(a, b, d)
                    if mg is None or mg < 0:
                        continue
                    assumed = a["radio_assumed"] or b["radio_assumed"]
                    grade = "inferred" if assumed else "plausible"
                    pairs[(a["id"], b["id"])] = _edge(a["id"], b["id"], grade, "link-budget", d,
                                                      min(a["seen"], b["seen"]), "model", margin=mg)
                    nbr[a["id"]][b["id"]] = d
                    nbr[b["id"]][a["id"]] = d
    return pairs, nbr


def rng_thin(pairs, nbr, nodes):
    """Relative-neighbourhood thinning: drop a-b when a node c (at least as 'infra' as the weaker
    end) is closer to both. Exact within one radio group because such a c is a's neighbour too."""
    keep = {}
    for (a, b), e in pairs.items():
        d = e["km"]
        need_infra = nodes[a]["infra"] and nodes[b]["infra"]
        witness = False
        for c, dac in nbr[a].items():
            if c == b or dac >= d or (need_infra and not nodes[c]["infra"]):
                continue
            dbc = nbr[b].get(c)
            if dbc is not None and dbc < d:
                witness = True
                break
        if not witness:
            keep[(a, b)] = e
    return keep


def build_edges(nodes, reported_hops, heard_by, mqtt_heard, now):
    edges, counts = {}, {g: 0 for g in GRADES}
    pairs, nbr = hypotheses(nodes)
    full = {"plausible": 0, "inferred_budget": 0}
    for e in pairs.values():
        full["plausible" if e["grade"] == "plausible" else "inferred_budget"] += 1
    thin = rng_thin(pairs, nbr, nodes)
    for k, e in thin.items():
        edges[frozenset(k)] = e
    # stronger evidence replaces a hypothesis for the same pair
    for a, b, kind in reported_hops:
        if a in nodes and b in nodes:
            na, nb_ = nodes[a], nodes[b]
            seen = min(x for x in (na["seen"], nb_["seen"]) if x)
            edges[frozenset((a, b))] = _edge(a, b, "reported", f"meshview-{kind}",
                                             km((na["lat"], na["lon"]), (nb_["lat"], nb_["lon"])), seen, "meshview")
    for a, b, t in heard_by:
        if a in nodes and b in nodes and a != b:
            na, nb_ = nodes[a], nodes[b]
            edges[frozenset((a, b))] = _edge(a, b, "reported", "aprs-igate-heard", km((na["lat"], na["lon"]),
                                             (nb_["lat"], nb_["lon"])), t, "aprs", directed=True)
    for a, b, t in mqtt_heard:
        k = frozenset((a, b))
        if a in nodes and b in nodes and k not in edges:
            na, nb_ = nodes[a], nodes[b]
            edges[k] = _edge(a, b, "inferred", "mqtt-gateway-heard (hops unknown)",
                             km((na["lat"], na["lon"]), (nb_["lat"], nb_["lon"])), t, "meshtastic", directed=True)
    out = list(edges.values())
    for e in out:
        counts[e["grade"]] += 1
    return out, counts, full


# ------------------------------------------------------------------ privacy + output
def privatize(nodes, edges, salt):
    ren = {}
    for n in nodes.values():
        if not n["infra"]:
            ren[n["id"]] = "p:" + hmac.new(salt, n["id"].encode(), hashlib.sha256).hexdigest()[:12]
    out_nodes = []
    for n in nodes.values():
        x = {k: n.get(k) for k in NODE_FIELDS}
        if not n["infra"]:
            x["id"] = ren[n["id"]]
            x["name"] = None
            x["lat"], x["lon"] = round(n["lat"], 2), round(n["lon"], 2)
            x["precision_km"] = 1.0
            x["seen"] = (n["seen"] // 3600) * 3600 if n["seen"] else None
        else:
            x["lat"], x["lon"] = round(n["lat"], 4), round(n["lon"], 4)
            x["precision_km"] = 0.01
        out_nodes.append(x)
    out_edges = []
    for e in edges:
        y = {k: e[k] for k in EDGE_FIELDS if k in e}
        y["a"], y["b"] = ren.get(e["a"], e["a"]), ren.get(e["b"], e["b"])
        if (e["a"] in ren or e["b"] in ren) and y.get("seen"):
            y["seen"] = (y["seen"] // 3600) * 3600
        out_edges.append(y)
    return out_nodes, out_edges


def load_previous(path):
    """Previous snapshot (v1 bluebox.socal/1 or v2) for carrying over sources that failed now."""
    if not path or not os.path.exists(path):
        return None
    try:
        return json.load(open(path))
    except ValueError:
        return None


def carry(prev, net):
    """Nodes of one network from the previous snapshot, with their old timestamps."""
    if not prev:
        return {}, [], None
    v1 = prev.get("schema") == "bluebox.socal/1"
    built = prev.get("built")
    src_time = built if v1 else (prev.get("sources", {}).get(net, {}) or {}).get("fetched_at") or built
    nodes = {}
    for n in prev.get("nodes", []):
        if n.get("net") != net:
            continue
        if not n.get("infra"):
            continue                       # personal devices are never carried (their ids are per-crawl)
        x = dict(id=n["id"], net=net, infra=True, name=n.get("name"), kind=n.get("kind"), lat=n["lat"],
                 lon=n["lon"], radio=n.get("radio"), radio_assumed=bool(n.get("radio_assumed")),
                 seen=n.get("seen"), sources=[net + " (carried)"])
        x["_radio"] = radio_aprs() if net == "aprs" else None
        nodes[x["id"]] = x
    heard = []
    for l in prev.get("links", prev.get("edges", [])):
        a, b = l.get("a"), l.get("b")
        if a in nodes and b in nodes and (l.get("kind") == "observed" or l.get("grade") == "reported"):
            heard.append((a, b, l.get("seen") or 0))
    return nodes, heard, src_time


def crawl(args, now=None, fetch=get_json):
    now = now or time.time()
    prev = load_previous(args.previous)
    sources, nodes, reported, heard_by, mqtt_heard = {}, {}, [], [], []

    def src(name, url, fn):
        t = time.time()
        try:
            res = fn()
            sources[name] = {"url": url, "fetched_at": iso(t), "status": "ok"}
            return res
        except Exception as e:  # noqa: BLE001  (any source failure is reported, never fatal)
            sources[name] = {"url": url, "fetched_at": None, "status": "error", "detail": f"{type(e).__name__}: {e}"[:160]}
            return None

    def cached(name):
        p = getattr(args, f"cache_{name}", None)
        return (lambda: json.load(open(p))) if p else (lambda: fetch(URLS[name]))

    mt = src("meshtastic", URLS["meshtastic"], cached("meshtastic"))
    if mt is not None:
        got, mq = meshtastic(mt, now)
        nodes.update(got)
        mqtt_heard += mq
        sources["meshtastic"]["nodes"] = len(got)
    mvn = src("meshview", URLS["meshview_nodes"], cached("meshview_nodes"))
    mve = cached("meshview_edges")() if mvn is not None else None
    if mvn is not None:
        got, hops = meshview(mvn, mve, now)
        added = 0
        for k, v in got.items():
            if k in nodes:
                nodes[k]["sources"].append("meshview")
                nodes[k]["seen"] = max(nodes[k]["seen"], v["seen"])
            else:
                nodes[k] = v
                added += 1
        reported += hops
        sources["meshview"].update(nodes=len(got), new_nodes=added, hops=len(hops),
                                   edges_url=URLS["meshview_edges"],
                                   note="edges carry no timestamp; a hop is dated by its older endpoint")
    mc = src("meshcore", URLS["meshcore"], cached("meshcore"))
    if mc is not None:
        got = meshcore(mc, now)
        nodes.update(got)
        sources["meshcore"]["nodes"] = len(got)
    lines = None
    if args.aprs_capture or args.aprs_callsign:
        lines = src("aprs", "aprs-is://rotate.aprs2.net:14580 (read-only, pass -1)",
                    lambda: aprs_listen(args.aprs_seconds, args.aprs_callsign, args.aprs_capture))
    if lines:
        got, hb = aprs(lines, now)
        nodes.update(got)
        heard_by += hb
        sources["aprs"]["nodes"] = len(got)
    else:
        why = sources.get("aprs", {}).get("detail") or "no operator callsign configured (APRS-IS refuses anonymous logins)"
        got, hb, t = carry(prev, "aprs")
        nodes.update(got)
        heard_by += hb
        sources["aprs"] = {"url": "aprs-is (read-only)", "fetched_at": t, "status": "carried" if got else "skipped",
                           "nodes": len(got), "detail": why}
    for name in ("meshtastic", "meshcore"):
        if sources[name]["status"] != "ok":
            got, _, t = carry(prev, name)
            nodes.update({k: v for k, v in got.items() if k not in nodes})
            sources[name].update(status="carried" if got else "error", fetched_at=t, nodes=len(got))
    nodes.update(nwr())
    sources["nwr"] = {"url": "https://www.radiostation.info (FCC antenna sites)", "fetched_at": None,
                      "status": "static", "list_date": NWR_LIST_DATE, "nodes": len(NWR)}
    for n in nodes.values():
        if n["seen"] is None:
            n["seen"] = int(now)
        if not n["infra"]:                      # round BEFORE any distance is computed, so edge
            n["lat"], n["lon"] = round(n["lat"], 2), round(n["lon"], 2)   # km/margin can't trilaterate
    edges, counts, full = build_edges(nodes, reported, heard_by, mqtt_heard, now)
    salt = os.urandom(16)
    out_nodes, out_edges = privatize(nodes, edges, salt)
    by_net = {}
    for n in out_nodes:
        by_net[n["net"]] = by_net.get(n["net"], 0) + 1
    doc = dict(schema=SCHEMA, built=iso(now), built_ts=int(now), bbox=list(BBOX), max_age_days=MAX_AGE_DAYS,
               receive_only=True, grades=GRADES, sources=sources, nodes=out_nodes, edges=out_edges,
               counts={"nodes": len(out_nodes), "nodes_by_net": by_net, "edges": len(out_edges),
                       "edges_by_grade": counts, "hypotheses_before_thinning": full},
               model={"path_loss": "log-distance from 100 m free-space reference, no terrain",
                      "exponent": {"infra-infra": 2.6, "infra-personal": 3.0, "personal-personal": 3.5},
                      "fade_margin_db": FADE_MARGIN_DB, "tx_dbm": TX_DBM, "antenna_dbi": {"infra": 5, "personal": 2},
                      "antenna_height_m": {"infra": 15, "personal": 2}, "thinning": "relative neighbourhood graph"},
               privacy="personal devices: per-crawl salted id, no name, ~1 km position, hour-rounded last seen")
    return doc


def main(argv=None):
    ap = argparse.ArgumentParser(description="LWeb SoCal topology crawl v2 (receive-only)")
    ap.add_argument("out", nargs="?", default="socal-topology.json")
    ap.add_argument("--previous", help="previous snapshot, for carrying over failed/skipped sources")
    ap.add_argument("--aprs-seconds", type=int, default=90)
    ap.add_argument("--aprs-callsign", default=os.environ.get("APRS_CALLSIGN") or None)
    ap.add_argument("--aprs-capture")
    for k in URLS:
        ap.add_argument(f"--cache-{k.replace('_', '-')}", dest=f"cache_{k}", help=f"read {k} from a saved file")
    a = ap.parse_args(argv)
    doc = crawl(a)
    with open(a.out, "w") as f:
        json.dump(doc, f, separators=(",", ":"))
    c = doc["counts"]
    print(f"{c['nodes']} nodes {c['nodes_by_net']} | {c['edges']} edges {c['edges_by_grade']} | "
          f"sources {{{', '.join(f'{k}: {v['status']}' for k, v in doc['sources'].items())}}}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
