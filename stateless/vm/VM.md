# Canoe VM (`stateless/vm/`)

A VM panel for Canoe built from three Google Drive docs in "Virtual Machines" (2026-12-20):
"Browser Virtual Serial", "Canoe enhanced Virtual Serial Port" and "Canoe and more VM". The docs are
AI-written; everything here was checked by running it, and the parts that were wrong or unsafe were changed
or left out (see Corrections).

## What runs

* **No x86 Linux guest.** Canoe had no in-browser x86 emulator before this branch (no v86, no QEMU-wasm).
  v86 itself (BSD-2, about 2-3 MB) would fit, but every bootable Linux image for it is 5-10 MB of GPL
  binaries (kernel + busybox) that would have to be committed with their sources, because the public
  copy.sh images send no CORS headers and cannot be loaded from raw.githack.com. The guest would also need a
  modified root filesystem to run a serial agent on ttyS0. That is a separate project; it is not done here.
* **What does run:** the HHVM / Harmony Q6 VM from hark-lweb (`q6sled.js`: x86-64 sled arena executed by a
  small interpreter, RP-13 stepper `hyperbit_step_rp13`, 268-byte state). Its virtual serial port ttyS0
  takes 13-byte RP-13 frames in and emits SLIP-framed frames out.

## Tabs (as in the doc, wired to real code)

| Tab | Does |
|---|---|
| Connectors | Bridges ttyS0 to: **Same browser** (BroadcastChannel `harmony-band-frames`, the same channel and JSON as the hark-lweb VM pages and phone pages, so they hear each other); **Band router** (`ws://127.0.0.1:8915/` only, LWB1 binary frames, the Track B node's `lweb_bandrouter.py`); **USB radio, listen only** (WebSerial, 115200 baud, KISS/RNode data frames decoded; the code takes the port's readable side only and never a writer); **Bluetooth, listen only** (Web Bluetooth, Nordic UART notifications; never writes). All off on every load. |
| Kernel cmdline | A pre-boot field read like `/proc/cmdline`: `vm_uuid=`, `bands=` (first is used, max 4), `console=ttyS0-3`. Unknown words are kept as flags; bad values are listed and ignored. |
| LLM | Off by default. Only `http://localhost:PORT` / `127.0.0.1` / `[::1]` (Ollama default 11434), no user:pass, no query, no path. One `POST /api/generate` with what you typed plus the VM state line; the answer is shown on ttyS1 as text and is never executed. |
| Sigil & Space | **Mint Sigil**: the Bell sigil (`bell/bell.js`) of the VM's 268-byte state. **Create New Space**: saves the state summary as an L-Web Space (`spaces/space.js` `encodeSpace` + `Library`) and links to it in Spaces. |

VM UUID: a random v4 UUID, kept per browser profile (`localStorage canoe.vm.uuid`), shown on the page,
replaceable from the cmdline tab. It is a name, not a secret.

Bands: the 14 bands of the node's band router (`node/lweb_bandframe.py` on hark-lweb `vm-track-b-nixos`), with
the 10 new profiles. `ham:*` bands carry plain text only and only through the band router, which appends
the operator's callsign; none is set, so the router refuses (`ham_no_callsign`). Canoe never sends binary
frames on ham bands and refuses ham bands in same-browser mode. No callsign is invented anywhere.

To use the band router from the githack page, start it with `LWEB_WS_ORIGINS=https://raw.githack.com`
(it accepts local pages only by default).

## Files

* `canoe-vm.js`: band table, SLIP/KISS, cmdline parser, URL guards, LLM call, `CanoeVM` (ttyS0 wrapper).
* `radio.js`, `q6sled.js`: copied unmodified from hark-lweb `harmony-vm-pages` @ 3f9619c
  (`web/vm/src/`); `tests/vm.test.mjs` checks their SHA-256.
* `index.html`: the page (mobile first, Canoe skins).
* `checks/test_vm_page.py`: headless Chromium at 390x844 (phone), with the real band router and the
  hark-lweb Q6 page; CI job `vm-page-headless`.

## Not tested

Real phones, a real USB radio (the WebSerial path is tested with injected KISS bytes; a real port needs a
user gesture and a device), Web Bluetooth with a device, a real Ollama server (a local stand-in answers
`/api/generate`), and the band router inside the NixOS guest from a browser (the test runs the same
router code on the host).

## Corrections to the docs

* "Browser x86 playground (Canoe)": Canoe had no x86 emulator; nothing in the docs adds one that works
  (the v86 snippets reference `images/vmlinuz` / `rootfs.ext2` that do not exist).
* WebSocket URLs `ws://localhost:8080/radio-mux`, `:8081-8083`: no such servers. The real one is the node's
  band router at `ws://127.0.0.1:8915/` (one socket, band in each frame, not one socket per band).
* JSON frames `{"uuid", "band", "payload": base64}`: the router speaks LWB1 binary frames (26-byte header);
  a VM UUID in every frame is not needed (node id is in the header).
* Newline-delimited serial framing (doc 2) breaks on binary payloads; doc 1's SLIP is right and is used.
* LLM "AGENT" loop that lets the model run `shell_exec` commands in the VM: dropped. The bridge is
  text in, text out, loopback only.
* "Mint Sigil ... via a shared 9p filesystem (/mnt/host)" and "Create New Space spawns a WebWorker running a
  fresh x86 emulator with a copy-on-write disk": not how Canoe works; Mint Sigil uses the Bell sigil and
  Create New Space uses L-Web Spaces.
* BroadcastChannel "L2 Ethernet switch" with an external AREDN websockify uplink: not built (no NIC in this
  VM, and an uplink to a public relay is out of scope).
* Band facts: MeshCore EU/UK current preset is 869.618 MHz BW 62.5 SF8 CR4/8 (869.525 MHz SF11 BW250 is the
  older long-range one); AREDN 9 cm in the US is 3300-3445 MHz, removed from Part 97 in 2020 with secondary
  use continuing pending FCC action (3.45-3.5 GHz ended 2022-04-14), not "interference-free"; AREDN, 2 m,
  70 cm and HF need a licence and station ID and forbid encryption, so they follow the ham rules.
