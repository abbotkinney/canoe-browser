# Canoe · SoCal topology v2

Phone-first, offline-first view of public Southern California radio networks (Meshtastic, MeshCore,
APRS, NOAA Weather Radio) plus, when you switch it on, a live view of **your own** LWeb nodes.
Open `stateless/socal/` from the Canoe shell or directly over HTTPS.

## What is new in v2
- **Evidence-graded edges** replace v1's "5 nearest neighbours" guesses. Grades, strongest first:
  `observed` (heard by our own receiver; none in a public snapshot), `reported` (meshview traceroute /
  neighbor-info hops, APRS-IS iGate heard-by), `overlay` (our MNP Overlay v3 / mailbox links, live only),
  `plausible` (published radio settings match and a terrain-free link budget closes inside the radio
  horizon), `inferred` (budget closes with an assumed preset, or an MQTT gateway heard the node with an
  unknown hop count). Each grade has its own confidence and half-life (`topology-v2.js`), so lines fade
  with age and stale ones leave routing.
- **Routes are labeled.** A route is "Observed" only if every hop is observed (or a live, probe-verified
  overlay hop). Everything else is shown as **ESTIMATE** with its weakest grade named.
- **Snapshot vs live.** The map is always labeled SNAPSHOT with its age (green < 8 h, amber < 48 h, red
  older). The Sources tab lists each source's own timestamp and status (`ok`, `carried` from an older
  snapshot, `skipped`, `error`, `static`). Only the "Your nodes" layer is live.
- **Live own-node layer** (off by default): reads the sanitized overlay view from the local band router at
  `ws://127.0.0.1:8915/` as a read-only `view` client (hark-lweb `topology-v2`, `node/lweb_bandrouter.py`):
  per peer, direct vs mailbox path, LAN/WAN class, latency, last seen, and fallback events. No addresses,
  keys, candidates or tokens reach the page. On a page served from another origin (e.g. raw.githack) the
  router must list that origin in `LWEB_WS_ORIGINS`.
- **Fresh snapshots** are crawled by hark-lweb `.github/workflows/topology-crawl.yml` into the data branch
  `topology-v2-data`. "Refresh snapshot" fetches it; if it is unreachable the stored snapshot stays.

## Runtime behavior
- Canvas map, no tiles, no CDN. `socal-topology.json`, `topology-v2.js` and the California outline are
  cached by the Canoe service worker (cache `canoe-shell-v1.8.0`). A refreshed snapshot is kept in the
  separate Cache API store `canoe-topology-data`, which service-worker upgrades do not delete; on open the
  newest valid snapshot (bundled or refreshed) wins.
- One finger pans, two fingers pinch-zoom, +/−/Fit buttons, tap a node for details, route from/to.
- RP13 engine verification is reported as a status; it never blanks the map.

## Trust boundary
- Receive-only: nothing here transmits to any radio or third-party node. A drawn line or route is evidence
  of varying strength, not proof of a working radio path and not permission to relay. The map is not an
  authority.
- Personal devices: per-crawl salted id, no name, position rounded to ~1 km before any distance is
  computed, last seen rounded to the hour. Nothing Find My / Apple related is read or stored.

## Maintenance
When the map's assets change, update together: `stateless/sw.js` (asset list + cache version),
`stateless/patch-manifest.json` (SHA-256), `tests/mobile-map.test.mjs`, `tests/topology-v2.test.mjs`,
and the headless check `socal/checks/test_topology_page.py`. `tools/socal_crawl.py` is a copy of
hark-lweb `topology/socal_crawl.py` (canonical).

## v2.1 phone UX (find yourself, resources first)

- **◎ Locate me** asks the browser for a position only when tapped. The fix (blue dot + accuracy ring) lives in page memory only: never sent, logged, stored or put in a URL. The map centres on it at ~8 km across (10 km when accuracy is worse than 2 km).
- Denied or unavailable location falls back to **Place / ZIP** search, run on the phone against `vendor/socal-places.json` (US Census 2023 Gazetteer places + ZCTA centroids, hand-entered LA neighbourhoods). No geocoder is called.
- The map opens at the last view the user moved to (localStorage `canoe.topology.view.v1`: centre rounded to 0.01°, width; written only after a pan, zoom or place pick, never from the fix) or a readable LA metro view (~60 km across). "Forget saved map view" is in Info.
- Zoomed out, nodes are grouped into bubbles (count in the middle, a ring showing the mix by type, and a per-type count line); bubbles split as you zoom and nodes are drawn individually below ~4 km across. Types have shapes as well as colours: MeshCore ◆, Meshtastic ●, APRS ▲, NOAA Weather Radio ■.
- Lines: above 25 km across only observed / reported / overlay evidence, faded, drawn between bubbles; RF-plausible below 25 km; inferred below 8 km.
- Tapping a node or bubble enlarges it (animated), zooms one capped step toward it (halves the width, never closer than 6 km on a tap), and shows a blip: type, best link grade, link count, hour-rounded last seen, distance from you. Tapping empty map shrinks it back.
- **Near** (the default sheet): NOAA weather radio and APRS fixed stations pinned, then mesh resources nearest to you / the chosen place / the map centre (in view). Personal devices are never listed. Tap a row to fly there.
- Orientation layer `vendor/socal-basemap.json`: Natural Earth 10m land (coastline) and roads (freeways), clipped and simplified (~35 KB). No tile server. Rebuild with `tools/socal_basemap.py`.
- **Spaces**: `vendor/lweb-spaces.json` lists our L-Web pages (Canoe VM, Ghost, Rectifier, Harmony, Harmony VM pages, Daemon cartridge, Sigils, Track B node, the hark-lweb node page, and the Canoe stateless pages), each pinned to a commit and opened from raw.githack. Spaces have no location: they appear in the Spaces tab, as a row in Near, and as one pinned "◇ Spaces" bubble above you (or above Venice before you locate). The bubble can be turned off in Filters.

## v3: observed paths and interop

* **Paths tab**: tap MeshCore or Meshtastic (USB / Bluetooth) to listen with your own radio,
  receive only. Every heard packet becomes a delivery-path record (`../PATH-RECORD.md`);
  consecutive hops between listed nodes become **observed** edges (white core, cyan glow, ×count).
  Tap a packet for its hop-by-hop list; the path is drawn with numbered hops.
* **Addresses**: the map is `lweb://8e59da20` (`@socal`); each node `lweb://8e59da20/n/<prefix>/<key>`,
  each Space `lweb://8e59da20/s/<slug>`, each path record `lweb://8e59da20/p/<base64url>`. Canoe's Go
  bar resolves them and opens the map at that node, Space or path.
* **GeoJSON**: export nodes + observed/estimated edges + path records; import a GeoJSON or
  path-record file (imported evidence is graded "reported").
* Check: `python stateless/socal/checks/test_topology_v3.py --canoe . --out v3-results.json --shots DIR`.

## v3-live: real delivery paths (meshview) and your radio's band

* **Live paths.** On load and every 5 min the map GETs
  `https://raw.githubusercontent.com/abbotkinney/hark-lweb/topology-live-data/paths-live.json`
  (`lweb.paths-live/1`, written every 10 min by hark-lweb `topology/live/meshview_live.py` from
  meshview.socalmesh.org traceroute + neighbour packets). Lines are drawn in pink as
  **reported (meshview, live)**: other people's receivers via MQTT, distinct from **observed** (your
  radio) and from estimates. Header badge: `Live · N min ago`, `Stale` after 30 min, `Bundled` when the
  file cannot be fetched and the copy stored with Canoe (`paths-live.json`, the first real file) is used.
  The Paths tab lists the newest real traceroutes; tapping one shows each hop (name, `!id`, SNR dB)
  and draws it. Every path also carries its `lweb.path-record/1` bytes, checked on the page.
  No synthetic path is shown by default (synthetic frames exist only in `checks/test_topology_v3.py`).
* **Your radio's band.** When a Meshtastic radio is connected, the want_config stream it already sends
  (Config.LoRaConfig + primary channel) gives region, preset, slot and centre frequency, computed with
  the firmware formula (`radio/mt-band.js`, pinned to meshtastic/firmware develop 6aba010c). Shown in the
  Paths tab radio row, e.g. `US · LONG_TURBO · slot 14 · 908.750 MHz · BW 500 kHz · SF11 · CR 4/8 ·
  carrier 0x1E ISM_US915_LORA`. Every heard Meshtastic packet / observed edge / exported record is tagged
  with the band. If the radio is not on a preset+frequency the live traffic uses, a note names the live
  presets. Read-only: nothing is written to the radio and nothing is transmitted.
* Checks: `tests/live-paths.test.mjs`, `tests/mt-band.test.mjs` (fixture want_config streams serialized by
  the official Meshtastic protobufs: `radio/band_vectors.json`, `radio/tools/band_vectors_mt.py`),
  headless `checks/test_topology_live.py`.
