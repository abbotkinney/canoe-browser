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
