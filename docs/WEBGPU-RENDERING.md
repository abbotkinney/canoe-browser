# Optional WebGPU point renderer

`prototype/webgpu-point-layer.js` adds a small offline-capable WebGPU renderer for normalized point layers used by VCF/Canoe visualizations.

## Contract

- The renderer accepts presentation records `{x,y,r,g,b,a}` in normalized clip coordinates. It does not encode, decode, sign, authenticate, or mutate VCF frames.
- The existing VCF wire codec and test vectors remain the source of truth.
- Callers must validate and resolve locators before passing display points to the renderer.
- WebGPU is optional. Keep the existing DOM/Canvas prototype as the CPU fallback when the API or adapter is unavailable.
- Device loss and browser differences must be handled by the caller; no transport or network dependency is introduced.

## Minimal use

```js
import { CanoeWebGPUPointLayer } from "./webgpu-point-layer.js";
const layer = await new CanoeWebGPUPointLayer(document.querySelector("canvas")).init();
layer.setPoints([{ x: -0.4, y: 0.2 }, { x: 0.35, y: -0.1, r: 0.3, g: 0.7, b: 1 }]);
```

The first renderer is deliberately a point layer, not a browser compositor. Thumbnail decoding, digest verification, VCF trust decisions, and offline resource storage remain outside the GPU pipeline.
