/* LWeb common GPU scene ABI v1 — Canoe CPU-side VCF adapter.
 * Contract source: abbotkinney/lweb/webgpu/SCENE-ABI-V1.md
 * All records are explicitly packed little-endian; never cast wire bytes to WGSL structs.
 */
export const LWEB_SCENE_ABI_VERSION = 1;
export const NODE_RECORD_BYTES = 32;
export const EDGE_RECORD_BYTES = 32;
export const MAX_INTEGRITY = 2;
export const MAX_TEXTURE_LAYER = 63;

const u32 = (value, name) => {
  if (!Number.isInteger(value) || value < 0 || value > 0xffffffff) {
    throw new RangeError(name + " must be an unsigned 32-bit integer");
  }
  return value;
};
const finite = (value, name) => {
  if (!Number.isFinite(value)) throw new RangeError(name + " must be finite");
  return value;
};

export function packNodeRecords(nodes) {
  if (!Array.isArray(nodes)) throw new TypeError("nodes must be an array");
  const bytes = new Uint8Array(Math.max(NODE_RECORD_BYTES, nodes.length * NODE_RECORD_BYTES));
  const view = new DataView(bytes.buffer);
  nodes.forEach((node, index) => {
    const offset = index * NODE_RECORD_BYTES;
    const x = finite(node.x, "node.x"), y = finite(node.y, "node.y");
    const size = finite(node.size ?? 0.035, "node.size");
    const integrity = u32(node.integrity ?? 0, "node.integrity");
    const kind = u32(node.kind ?? 0, "node.kind");
    const textureLayer = u32(node.textureIndex ?? node.texture_layer ?? 0, "node.textureLayer");
    if (Math.abs(x) > 1 || Math.abs(y) > 1) throw new RangeError("node coordinates must be normalized to [-1,1]");
    if (size <= 0 || size > 0.25) throw new RangeError("node size must be in (0,0.25]");
    if (integrity > MAX_INTEGRITY) throw new RangeError("integrity must be 0 unknown, 1 verified, or 2 failed");
    if (textureLayer > MAX_TEXTURE_LAYER) throw new RangeError("texture layer must be 0..63");
    view.setFloat32(offset, x, true);
    view.setFloat32(offset + 4, y, true);
    view.setFloat32(offset + 8, size, true);
    view.setUint32(offset + 12, integrity, true);
    view.setUint32(offset + 16, kind, true);
    view.setUint32(offset + 20, textureLayer, true);
    // ABI v1 reserved words at offsets 24 and 28 remain zero.
  });
  return bytes;
}

export function packEdgeRecords(edges) {
  if (!Array.isArray(edges)) throw new TypeError("edges must be an array");
  const bytes = new Uint8Array(Math.max(EDGE_RECORD_BYTES, edges.length * EDGE_RECORD_BYTES));
  const view = new DataView(bytes.buffer);
  edges.forEach((edge, index) => {
    const offset = index * EDGE_RECORD_BYTES;
    const ax = finite(edge.ax, "edge.ax"), ay = finite(edge.ay, "edge.ay");
    const bx = finite(edge.bx, "edge.bx"), by = finite(edge.by, "edge.by");
    if ([ax, ay, bx, by].some(value => Math.abs(value) > 1)) {
      throw new RangeError("edge endpoints must be normalized to [-1,1]");
    }
    if (Math.hypot(bx - ax, by - ay) < 0.0001) throw new RangeError("edge endpoints must be distinct");
    if (![0, 1, "forward", "reverse"].includes(edge.direction ?? "forward")) throw new RangeError("edge direction must be forward/0 or reverse/1");
    const direction = edge.direction === "reverse" || edge.direction === 1 ? 1 : 0;
    const kind = u32(edge.kind ?? 0, "edge.kind");
    view.setFloat32(offset, ax, true);
    view.setFloat32(offset + 4, ay, true);
    view.setFloat32(offset + 8, bx, true);
    view.setFloat32(offset + 12, by, true);
    view.setUint32(offset + 16, direction, true);
    view.setUint32(offset + 20, kind, true);
    // ABI v1 reserved words at offsets 24 and 28 remain zero.
  });
  return bytes;
}
