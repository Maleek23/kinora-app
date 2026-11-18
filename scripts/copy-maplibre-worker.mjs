// MapLibre 6 parses map tiles in a module worker (dist/maplibre-gl-worker.mjs,
// which imports dist/maplibre-gl-shared.mjs). Serve both as plain static files
// so the dev server doesn't rewrite them; runs after every npm install.
import fs from "node:fs";
import path from "node:path";
const src = path.resolve("node_modules/maplibre-gl/dist"), out = path.resolve("client/public/vendor/maplibre-gl");
if (!fs.existsSync(src)) process.exit(0);
fs.mkdirSync(out, { recursive: true });
for (const f of ["maplibre-gl-worker.mjs", "maplibre-gl-shared.mjs"]) fs.copyFileSync(path.join(src, f), path.join(out, f));
console.log("[maplibre] worker copied to client/public/vendor/maplibre-gl");
