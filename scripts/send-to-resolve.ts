/**
 * Copies a generated .cube into the folder DaVinci Resolve scans for LUTs,
 * so it appears in the Color page without any scripting (works on the free
 * edition, where the external API is disabled).
 *
 * Usage: node send-to-resolve.mjs <look.cube> [name-in-resolve.cube]
 */
import fs from "node:fs/promises";
import path from "node:path";

const src = process.argv[2];
if (!src) {
  console.error("Usage: node send-to-resolve.mjs <look.cube> [name-in-resolve.cube]");
  process.exit(1);
}

const appData = process.env.APPDATA;
if (!appData) {
  console.error("APPDATA is not set - cannot locate the Resolve support folder.");
  process.exit(1);
}

const lutDir = path.join(appData, "Blackmagic Design", "DaVinci Resolve", "Support", ".LUT");
const dest = path.join(lutDir, process.argv[3] || path.basename(src));

await fs.mkdir(lutDir, { recursive: true });
await fs.copyFile(path.resolve(src), dest);

console.log("copied to:", dest);
console.log("");
console.log("In Resolve: Color page -> LUT browser -> right-click -> Refresh,");
console.log("then drag the LUT onto a node, or use the node's LUT picker.");
