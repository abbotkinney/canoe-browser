# Canoe · SoCal transmitters (BlueBox observation layer)

Open `stateless/socal/` in Canoe. Before anything is drawn, `rp13-gate.js` proves the RP13
engine: all golden vectors in `vendor/vectors.json` must decode exactly, and seven admission
checks (HELLO, TABLE_PTR prerequisites, lease expiry, bad node ID) must give the RFC result.
If any check fails, the page refuses to show data. The engine and vectors are vendored
unmodified from abbotkinney/RP13 @ 7b18bf6 (MIT).

- Data: `socal.json`, built by `tools/socal_crawl.py` from meshmap.net, map.meshcore.io,
  APRS-IS (read-only, needs your callsign) and NOAA Weather Radio sites.
- Evidence grades: authorized > received > reported > imported > inferred. Grades only rise
  with new evidence. Old observations fade over 14 days.
- Offline: Leaflet and a California outline are bundled; tiles are used only when online.
  The service worker caches the page and data.
- Skins: colors come from CSS custom properties (`--bg`, `--panel`, `--line`, `--ink`,
  `--muted`, `--accent`, `--net-*`). A Canoe skin overrides those.
- Boundary: every node is third-party and receive-only. Seeing a node is not permission to
  relay through it. Personal devices are rounded to about 1 km and unnamed.
