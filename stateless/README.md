# Canoe Stateless

A portable, no-account static entry point for Canoe. It is a frontend to the Canoe resource model, not a replacement for the future Canoe runtime or OS.

## Deploy
Serve this directory as a static site over HTTPS. No build step or backend is required. On Render, publish path is `stateless`.

## Update model
- Git commits to the configured deployment branch trigger a new static deploy.
- The service worker checks for a new worker script on navigation and refresh, caches the shell for offline use, and offers a reload when a new worker is installed.
- `patch-manifest.json` publishes the release channel/version/notes.
- A browser cannot be remotely made to ignore its sandbox, grant USB/serial/Bluetooth/UDP access, or install privileged OS code. The update channel updates Canoe's own web assets only.
- Runtime extensions must be supplied by a trusted Canoe host/OS adapter with explicit capability grants. Never execute arbitrary remote patch code or treat a patch as permission escalation.

## Local data
Bookmarks are stored in the current browser profile and can be exported/imported as `canoe-state-v1` JSON. No account or server-side user database is used.

## Current limits
The web shell opens normal HTTP(S) destinations directly. It does not proxy websites, access arbitrary LAN hosts on behalf of the user, or tunnel full internet traffic over LoRa. The browser's normal origin, permission, and storage policies still apply.
