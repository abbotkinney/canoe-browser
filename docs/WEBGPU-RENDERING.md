# Canoe VCF WebGPU visualization

## Existing VCF work

Canoe already contains:
- the proposed Venetian Common Frame architecture in `docs/VENETIAN_COMMON_FRAME_SPEC_V0.1.md`;
- the proposed 13-byte wire profile in `docs/VCF_13_BYTE_WIRE_PROFILE_DRAFT_0.1.md`;
- the JavaScript wire codec in `prototype/vcf-wire.js`;
- canonical example vectors in `prototype/vcf-wire-test-vectors.json`;
- a local wire test page in `prototype/vcf-wire-tests.html`;
- a local point-first exchange simulator in `prototype/vcf-simulator.html`.

These are draft/prototype artifacts, not a ratified or deployed interoperable VCF network. The wire profile's proposed message-kind values, locator types, capability negotiation, and trust profile remain subject to ratification.

## GPU scene renderer

`prototype/vcf-gpu-scene.js` adds `VCFSceneGPU`, a presentation-only renderer for already-resolved VCF resource graphs. It now routes GPU allocations, memory accounting, resource IDs, bind groups, pipelines, and command submission through the pinned LWebGPUContext compatibility snapshot in `vendor/lweb-gpu-runtime.js`. A Canoe scene can also receive an already-initialized shared LWebGPUContext instance.

- Point records are packed by the CPU adapter into the LWeb common scene ABI v1: aligned 32-byte node records.
- Forward and reverse references are packed into 32-byte directed-edge records using the same ABI v1 offsets and drawn as instanced GPU quads.
- The ABI version is independent of VCF and RP13 protocol versions; reserved words are zero-filled and covered by tests.
- Nodes are instanced circles or thumbnail cards.
- Thumbnail images are uploaded as layers of a 128×128 texture array. The caller supplies locally decoded images; no remote thumbnail fetch is required.
- Integrity state is visibly encoded: 0 unknown, 1 verified, 2 failed. Verified/failed status must be computed by the CPU resolver before scene upload.
- The renderer supports up to 100,000 nodes, 200,000 edges, and 63 thumbnail layers within the declared demo limits.

Open `prototype/vcf-gpu-demo.html` from a local HTTP server to see a sample point-first graph.

## Shared architecture with LWeb and RP13

- Scene ABI definition: `prototype/lweb-scene-abi-v1.js` is Canoe's CPU-side implementation of LWeb scene ABI v1. It packs the canonical 32-byte node and directed-edge records, including zeroed reserved words.
- Resource lifecycle: `vendor/lweb-gpu-runtime.js` is pinned to the LWeb runtime commit documented in `docs/LWEB-GPU-RUNTIME-PIN.md`. It supplies bounded allocation, unique resource IDs, explicit release, and centralized device/queue ownership.
- Canoe's VCF renderer uses that runtime rather than making untracked GPU allocations directly. The renderer's protocol parsing, locator resolution, digest checks, and authority decisions remain outside the GPU runtime.

## Shared architecture with RP13

RP13 and Canoe use the same broad receiver-side GPU pattern: CPU validates compact protocol data, packs typed storage records, compute/scene buffers stay resident on the GPU, and render passes draw points, edges, and overlays. RP13 specializes in geographic anchor resolution and XOR scanlines; Canoe specializes in VCF point/resource graphs and thumbnail cards. The GPU is a renderer/accelerator, not a protocol authority.

## Trust boundaries

- Decode VCF frames and TLVs with `VCFWire` on the CPU.
- Resolve locators and explicit forward/reverse subject references on the CPU.
- Verify resource digests before marking a node verified or uploading its thumbnail.
- Do not pass raw VCF frames to WGSL and do not make identity, authorization, revocation, signature, or integrity decisions in a shader.
- The 64-bit subject hash is a lookup key, not a cryptographic digest.
- WebGPU is optional. Retain the existing DOM/Canvas CPU path when unavailable.
- The scene renderer does not implement transport, offline storage, or the complete Canoe browser.

## Basic API

```js
import { VCFSceneGPU } from "./vcf-gpu-scene.js";
const scene = await new VCFSceneGPU({ canvas }).init();
await scene.uploadThumbnail(1, localImageBitmap);
scene.setScene({
  nodes: [{ x: -0.4, y: 0.2, integrity: 1, textureIndex: 1 }],
  edges: [{ ax: -0.4, ay: 0.2, bx: 0.3, by: -0.1, direction: "forward" }]
});
```

This is an executable rendering increment, not proof of browser GPU conformance or performance. Run the demo on target devices and compare scene data with the CPU VCF resolver.
