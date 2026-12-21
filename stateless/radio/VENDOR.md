`codex.js`, `codex.json`, `meshcore.js`, `meshtastic.js`, `radio_vectors.json` (and `../tests/radio.test.mjs`)
are copied byte for byte from abbotkinney/hark-lweb `stateless/radio/` at commit
368d230979c950a344e65f373384af4b4aa522b4 (branch `beta`). They are not modified here; the path
record wraps them (`path-carry.js`, `path-listen.js`) and adds codex profile 0x50 at runtime
(`withPathProfile`).
