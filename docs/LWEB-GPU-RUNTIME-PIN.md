# LWeb GPU runtime pin for Canoe

Canoe's optional VCF WebGPU renderer consumes the LWeb resource-manager API through a vendored compatibility snapshot.

- Upstream repository: abbotkinney/lweb
- Upstream branch at import: feat/webgpu-receiver-acceleration
- Pinned upstream commit: 2758246fa97a2ac175501b414670316a9f62b19c
- Local snapshot: vendor/lweb-gpu-runtime.js
- Shared scene contract: LWeb webgpu/SCENE-ABI-V1.md

The snapshot is intentionally dependency-free. It is not a second protocol implementation and does not grant authority. Canoe's VCF CPU decoder/resolver remains responsible for validating input and setting integrity status before scene packing.

When updating the pin:
1. Review the corresponding LWeb runtime and scene ABI changes.
2. Preserve resource IDs, memory-budget checks, and explicit destruction semantics.
3. Run node --test tests/*.test.mjs and the module syntax checks in .github/workflows/vcf-tests.yml.
4. Update the pinned commit above and the matching source comment in the vendor file.
5. Do not silently change ABI v1 field offsets; introduce a new ABI version and adapter if needed.

This is a source snapshot, not a live cross-repository import. The two copies must be reconciled deliberately when LWeb changes.
