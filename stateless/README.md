# Canoe Stateless

A portable, no-account static entry point for Canoe. It is a frontend to the Canoe resource model, not a replacement for the future Canoe runtime or OS.

## Deploy

Serve this directory as a static site over HTTPS. No build step or backend is required. On Render, publish path is `stateless`.

## Runtime contract

See [runtime-contract.md](./runtime-contract.md). The browser shell exposes `window.CanoeRuntime` and uses a deliberately unprivileged fallback. A trusted future host/OS may provide `window.CANOE_HOST_RUNTIME` before `runtime.js` loads. The host, not a webpage or remote patch, owns permission grants, identity, revocation, and hardware adapters.

## Patch manager

- `patch-manifest.json` follows `patch-manifest.schema.json`.
- The shell checks schema marker, minimum-shell compatibility, and SHA-256 hashes for every listed same-origin asset using Web Crypto.
- The service worker installs the new shell and automatically activates it after its precache succeeds. The open page reloads when the new worker takes control.
- Increment the shell version in `index.html`, cache name in `sw.js`, and manifest version together for each release.
- The manifest hashes detect corruption or mismatched assets. They are **not a digital signature** and do not prove who published a release. Trust currently comes from the HTTPS origin and repository/deployment controls. A later signed-release design can pin an Ed25519 public key in the shell; the private key must never be stored in this repository or frontend.
- The patch manager updates Canoe's own static assets only. It never evaluates downloaded JavaScript, installs OS code, or expands browser permissions.

## Release checklist

1. Update shell and service-worker versions.
2. Publish the new asset files.
3. Calculate SHA-256 over the exact UTF-8 bytes served for each asset and update the manifest.
4. Validate the manifest against the schema.
5. Commit to the deployment branch; Render auto-deploys.
6. Confirm the deployment is live, then verify the manifest and asset hashes in a browser.

## Local data

Bookmarks are stored in the current browser profile and can be exported/imported as `canoe-state-v1` JSON. No account or server-side user database is used.

## Current limits

The web shell opens normal HTTP(S) destinations directly. It does not proxy websites, access arbitrary LAN hosts on behalf of the user, or tunnel full internet traffic over LoRa. Browser origin, permission, and storage policies still apply. Real UDP/LoRa/device support requires a trusted host runtime and installed adapter.
