# Canoe Browser — single-branch recovery checkpoint

**Date:** 2026-12-21  
**Branch:** `work/canoe-single-save-2026-12-21`  
**Base:** `main` at `0011aa2f0f36f1fa1b9755a440bcb62af37c5e49`

## Purpose

This is the one new additive save branch requested for Canoe Browser. It does not replace, delete, rewrite, or force-update any existing branch or pull request.

## Existing work preserved

The repository had 26 branches at the start of this task. The following open PR work remains on its original branch and has not been merged or modified:

- PR #1 — VCF capability negotiation and two-peer simulation (`feature/vcf-capability-status-peer-sim`)
- PR #3 — Canoe/L-Web/RP-13E/BeachBoard architecture alignment (`audit/canoe-ecosystem-alignment-2026-12`)
- PR #5 — Canoe L-Web scene runtime (`feat/canoe-lweb-scene-runtime-v1`)
- PR #6 — Canoe network entry / Android captive portal (`feat/canoe-network-entry-v1`)
- PR #7 — Venice Connect portal foundation (`feat/venice-connect-portal-foundation`)

These branches are substantially behind or diverged from current `main` (the comparison API reported 220–243 commits behind for the examined PR heads). They must not be blindly merged or rebased. Preserve their unique commits and resolve their bases in a separate, tested integration pass.

## Current-main files reviewed

- `package.json` — currently exposes `test:vcf` only.
- `.github/workflows/ci.yml` — Node 20, VCF test command, syntax checks for VCF and GPU scene modules, required prototype assets.
- `.github/workflows/vcf-tests.yml` — second VCF/GPU check workflow; overlaps the VCF part of `ci.yml`.
- `prototype/vcf-wire.js` — 13-byte header codec and ANNOUNCE/INQUIRE/LOCATE operations.
- `tests/vcf-wire.test.mjs` — four current VCF wire tests.

## Test performed

The exact current-main VCF codec and test file contents were retrieved from GitHub and reproduced in an isolated local test directory for execution:

- `node --test tests/vcf-wire.test.mjs`: **4 passed, 0 failed**.
- `node --check prototype/vcf-wire.js`: **passed**.

The execution environment could not clone GitHub (DNS/network unavailable), so this is a test of the retrieved source content, not a full repository checkout or GitHub Actions run. No Android build, live portal, device, or transport test was performed.

## Important recovery limitation

GitHub exposes committed repository refs and PR diffs, not an uncommitted working tree on the user's computer. No local Canoe files or uncommitted changes were attached to this task. Therefore this checkpoint does **not** claim to have captured or committed the user's uncommitted work. Do not overwrite or reconstruct that work from guesses. To save it, provide the changed files/archive or push a temporary recovery ref; then compare against this branch and preserve all unique content before applying fixes.

## Fix decision

No code fix is applied in this checkpoint. The reviewed current-main VCF tests pass. The duplicated VCF CI coverage is a cleanup candidate, but changing workflows before reconciling the open PR branches would be premature. Stop here pending the actual local worktree or an explicit selection of which open PR work to integrate first.

## Safety

- No old branches deleted.
- No old branches force-updated.
- No existing PR merged, closed, or rewritten.
- One new branch created from current `main`.
- This file is an audit/recovery checkpoint, not a protocol change or implementation claim.
