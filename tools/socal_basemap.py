#!/usr/bin/env python3
"""Build the small OFFLINE orientation layer for the SoCal topology page.

Outputs (both cached by the service worker; the page makes no geocoder or tile requests):
  stateless/socal/vendor/socal-basemap.json  land polygons (coastline) + major freeways, simplified
  stateless/socal/vendor/socal-places.json   map labels (tiered) + offline search list (places, LA
                                             neighbourhoods, ZIP centroids)

Sources (all public domain):
  Natural Earth 10m land and roads  https://github.com/nvkelso/natural-earth-vector (geojson/)
  US Census 2023 Gazetteer: places + ZCTAs  https://www2.census.gov/geo/docs/maps-data/data/gazetteer/2023_Gazetteer/
  LA neighbourhood points: hand-entered approximate centres (labels/search only, ~0.5 km).

Usage: python tools/socal_basemap.py --src DIR_WITH_DOWNLOADS --out stateless/socal/vendor
Needs: pip install shapely
"""
import argparse
import csv
import json
import math
import os

from shapely.geometry import box, shape, mapping, Point  # noqa: F401

BBOX = (32.4, 35.9, -121.2, -114.0)  # S, N, W, E

INTERSTATES = {"5", "8", "10", "15", "40", "105", "110", "210", "215", "405", "605", "710"}
US_ROUTES = {"101", "395", "95"}
# California freeways worth drawing beyond Natural Earth's "Major Highway" class
CA_FREEWAYS = {"1", "2", "14", "22", "55", "57", "60", "73", "91", "118", "133", "134", "170", "241", "261", "52", "54", "56", "78", "94", "125", "163", "905", "58", "62", "111", "126", "138", "86"}

# label tiers: 1 = whole-region view, 2 = metro view (W <= 160 km), 3 = city view (W <= 60 km), 4 = local (W <= 18 km)
TIER1 = {"Los Angeles": (34.0522, -118.2437, 60), "San Diego": None, "Santa Barbara": None, "Bakersfield": None,
         "Palm Springs": None, "San Bernardino": None, "Lancaster": None, "Temecula": None, "El Centro": None,
         "Barstow": None, "Victorville": None, "Ventura": None}
TIER2 = ["Santa Monica", "Long Beach", "Pasadena", "Anaheim", "Irvine", "Burbank", "Glendale", "Torrance", "Oxnard",
         "Riverside", "Ontario", "Santa Clarita", "Malibu", "Thousand Oaks", "Huntington Beach", "Oceanside",
         "Escondido", "Carlsbad", "Santa Ana", "Pomona", "Palmdale", "Simi Valley", "Corona", "Fontana",
         "Redlands", "Hemet", "Indio", "Chula Vista", "El Cajon", "Lompoc", "Santa Maria", "San Clemente",
         "Laguna Beach", "Newport Beach", "Avalon", "Big Bear Lake"]
# LA neighbourhoods (not census places). Approximate centres, labels and search only.
HOODS = {
    "Venice": (33.9850, -118.4695, 2), "Downtown LA": (34.0485, -118.2500, 3), "Hollywood": (34.0983, -118.3267, 3),
    "LAX": (33.9416, -118.4085, 3), "San Pedro": (33.7361, -118.2923, 3), "Westwood": (34.0635, -118.4455, 3),
    "Silver Lake": (34.0869, -118.2702, 4), "Echo Park": (34.0782, -118.2606, 4), "Koreatown": (34.0618, -118.3004, 4),
    "Mar Vista": (34.0029, -118.4307, 4), "Playa del Rey": (33.9566, -118.4434, 4), "Playa Vista": (33.9737, -118.4279, 4),
    "Palms": (34.0244, -118.4034, 4), "Van Nuys": (34.1867, -118.4490, 3), "North Hollywood": (34.1722, -118.3789, 3),
    "Encino": (34.1592, -118.5012, 4), "Woodland Hills": (34.1683, -118.6059, 3), "Northridge": (34.2283, -118.5368, 3),
    "Sherman Oaks": (34.1508, -118.4490, 4), "Eagle Rock": (34.1392, -118.2134, 4), "Highland Park": (34.1153, -118.1923, 4),
    "Boyle Heights": (34.0339, -118.2053, 4), "Watts": (33.9400, -118.2417, 4), "Wilmington": (33.7800, -118.2617, 4),
    "Pacific Palisades": (34.0481, -118.5265, 4), "Brentwood": (34.0520, -118.4732, 4), "Westchester": (33.9597, -118.3999, 4),
    "Chatsworth": (34.2572, -118.6012, 4), "Sylmar": (34.3078, -118.4492, 4), "Tujunga": (34.2522, -118.2884, 4),
    "Mid-City": (34.0400, -118.3500, 4), "Del Rey": (33.9930, -118.4170, 4), "Studio City": (34.1396, -118.3870, 4),
    "Los Feliz": (34.1090, -118.2850, 4), "Leimert Park": (34.0050, -118.3320, 4), "Harbor City": (33.7900, -118.2970, 4),
}
ALIASES = {"DTLA": "Downtown LA", "LA": "Los Angeles", "SaMo": "Santa Monica", "Venice Beach": "Venice", "SD": "San Diego"}


def inb(lat, lon):
    return BBOX[0] <= lat <= BBOX[1] and BBOX[2] <= lon <= BBOX[3]


def q(v):
    return round(v, 3)


def gaz(path):
    with open(path, encoding="utf-8") as f:
        return [{k.strip(): v.strip() for k, v in r.items()} for r in csv.DictReader(f, delimiter="\t")]


def clean(name):
    for s in (" city", " CDP", " town"):
        if name.endswith(s):
            return name[: -len(s)]
    return name


def lines_of(geom):
    if geom.is_empty:
        return []
    if geom.geom_type == "LineString":
        return [geom]
    return [g for g in getattr(geom, "geoms", []) if g.geom_type == "LineString"]


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--src", required=True)
    ap.add_argument("--out", required=True)
    a = ap.parse_args()
    clip = box(BBOX[2], BBOX[0], BBOX[3], BBOX[1])

    land = []
    for f in json.load(open(os.path.join(a.src, "land.geojson")))["features"]:
        g = shape(f["geometry"])
        if not g.intersects(clip):
            continue
        g = g.intersection(clip).simplify(0.0012, preserve_topology=True)
        for p in ([g] if g.geom_type == "Polygon" else getattr(g, "geoms", [])):
            if p.geom_type != "Polygon" or p.area < 1e-4:
                continue
            land.append([[q(x), q(y)] for x, y in p.exterior.coords])

    roads = []
    for f in json.load(open(os.path.join(a.src, "roads.geojson")))["features"]:
        pr = f["properties"]
        name = (pr.get("name") or "").strip()
        major = pr.get("type") == "Major Highway"
        if not name or not name.isdigit():
            continue
        if not (major or name in CA_FREEWAYS or name in INTERSTATES or name in US_ROUTES):
            continue
        g = shape(f["geometry"])
        if not g.intersects(clip):
            continue
        ref = ("I-" if name in INTERSTATES else "US " if name in US_ROUTES else "CA ") + name
        cls = 1 if name in INTERSTATES or name in US_ROUTES else 2
        for ln in lines_of(g.intersection(clip).simplify(0.004)):
            roads.append({"ref": ref, "c": cls, "p": [[q(x), q(y)] for x, y in ln.coords]})

    places, seen = [], set()
    rows = [r for r in gaz(os.path.join(a.src, "2023_Gaz_place_national.txt")) if r["USPS"] == "CA"]
    for r in rows:
        lat, lon = float(r["INTPTLAT"]), float(r["INTPTLONG"])
        if not inb(lat, lon):
            continue
        n = clean(r["NAME"])
        city = r["LSAD"] == "25"
        if n in TIER1:
            if TIER1[n]:
                lat, lon, _ = TIER1[n]
            tier = 1
        elif n in TIER2:
            tier = 2
        else:
            tier = 3 if city else 4
        rec = [n, round(lat, 4), round(lon, 4), tier, "city" if city else "place"]
        if n == "Los Angeles":
            rec.append(60)  # hide the city-wide label once "Downtown LA" and the neighbourhoods take over
        places.append(rec)
        seen.add(n)
    for n, (lat, lon, tier) in HOODS.items():
        if n not in seen:
            places.append([n, lat, lon, tier, "neighbourhood"])
    places.sort(key=lambda r: (r[3], r[0]))

    pts = [(p[0], p[1], p[2]) for p in places]

    def nearest(lat, lon):
        k = math.cos(math.radians(lat))
        return min(pts, key=lambda p: (p[1] - lat) ** 2 + ((p[2] - lon) * k) ** 2)[0]

    zips = []
    for r in gaz(os.path.join(a.src, "2023_Gaz_zcta_national.txt")):
        lat, lon = float(r["INTPTLAT"]), float(r["INTPTLONG"])
        if r["GEOID"][:2] in ("90", "91", "92", "93") and inb(lat, lon):
            zips.append([r["GEOID"], round(lat, 4), round(lon, 4), nearest(lat, lon)])
    zips.sort()

    os.makedirs(a.out, exist_ok=True)
    meta = {"bbox": BBOX, "sources": ["Natural Earth 10m land + roads (public domain)", "US Census 2023 Gazetteer places + ZCTAs (public domain)", "hand-entered LA neighbourhood centres"]}
    json.dump({"schema": "canoe.socal.basemap/1", **meta, "land": land, "roads": roads},
              open(os.path.join(a.out, "socal-basemap.json"), "w"), separators=(",", ":"))
    json.dump({"schema": "canoe.socal.places/1", **meta, "fields": {"places": ["name", "lat", "lon", "tier", "kind", "hide_below_km?"], "zips": ["zip", "lat", "lon", "near"]},
               "aliases": ALIASES, "places": places, "zips": zips},
              open(os.path.join(a.out, "socal-places.json"), "w"), separators=(",", ":"))
    print(f"land rings {len(land)}, road lines {len(roads)}, places {len(places)}, zips {len(zips)}")


if __name__ == "__main__":
    main()
