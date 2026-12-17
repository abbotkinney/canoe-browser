/** Build a self-contained static portal from the canonical adapter/core sources. */
import { cp, mkdir } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = dirname(fileURLToPath(import.meta.url));
const portal = resolve(root, "portal");
const copies = [
  ["core/stateless.js", "portal/core/stateless.js"],
  ["atlas/atlas.js", "portal/atlas/atlas.js"],
  ["adapters/android.js", "portal/adapters/android.js"],
  ["adapters/passpoint.js", "portal/adapters/passpoint.js"],
  ["adapters/openroaming.js", "portal/adapters/openroaming.js"],
  ["adapters/lweb-topology.js", "portal/adapters/lweb-topology.js"],
  ["atlas/demo-feed.json", "portal/demo-feed.json"]
];
for (const [source, destination] of copies) {
  const target = resolve(root, destination);
  await mkdir(dirname(target), { recursive: true });
  await cp(resolve(root, source), target);
}
console.log(`Venice Connect portal bundle prepared: ${copies.length} runtime/data files`);
