/**
 * Checks the numbers the landing page states against the engine.
 *   npx tsx scripts/landing/check-counts.ts
 */
import { LOOKS_BY_SECTION, PRINT_NEGATIVES } from "../../client/src/lib/lab/pipeline";
import { STYLE_RECIPES, STYLE_FAMILIES } from "../../client/src/lib/lab/styles";
import { COLOR_PRINTS } from "../../client/src/lib/lab/filmsim/sim";
import { LOG_SPACES } from "../../client/src/lib/lab/logspaces";
import { COUNTS, FAMILIES, LIBRARY, COMPARE_LOOKS } from "../../client/src/pages/info/landing-data";

const film = LOOKS_BY_SECTION.filter(s => ["Cinema", "Photo", "Slide & Instant", "Black & White"].includes(s.section)).reduce((n, s) => n + s.looks.length, 0);
const all = LOOKS_BY_SECTION.flatMap(s => s.looks);
const got = { styles: STYLE_RECIPES.length, families: STYLE_FAMILIES.length, filmStocks: film, negatives: PRINT_NEGATIVES.length, prints: COLOR_PRINTS.length, cameraInputs: LOG_SPACES.length };
let ok = true;
for (const k of Object.keys(got) as (keyof typeof got)[]) if (got[k] !== COUNTS[k]) { ok = false; console.log(`COUNTS.${k}: page ${COUNTS[k]}, engine ${got[k]}`); }
for (const [f, n] of FAMILIES) { const e = STYLE_RECIPES.filter(r => r.family === f).length; if (e !== n) { ok = false; console.log(`family ${f}: page ${n}, engine ${e}`); } }
for (const l of [...LIBRARY, ...COMPARE_LOOKS]) { const e = all.find(x => x.id === l.id); if (!e || e.name !== l.name) { ok = false; console.log(`look ${l.id}: page "${l.name}", engine "${e?.name}"`); } }
console.log(ok ? "landing counts match the engine" : "MISMATCH"); if (!ok) process.exitCode = 1;
