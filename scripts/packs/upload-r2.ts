/**
 * Build the split LUT packs and upload them to Cloudflare R2.
 *
 *   npm run packs:upload                      build all packs (split per input), then upload
 *   npm run packs:upload -- --skip-build      upload what's already in --dir
 *   npm run packs:upload -- --dir <folder>    where the zips are built/read (default .tmp/packs-upload)
 *   npm run packs:upload -- --force           upload even when R2 already has a file of the same size
 *   npm run packs:upload -- --dry-run         list what would be uploaded, send nothing
 *
 * Needs R2_ACCOUNT_ID, R2_ACCESS_KEY_ID, R2_SECRET_ACCESS_KEY and R2_BUCKET
 * (optional R2_PREFIX, default "packs/"); the same values the server uses.
 * Building takes ~15 minutes of one CPU core and ~2.5 GB of free disk.
 * Uploads are single signed PUTs (R2 accepts up to 5 GB each), streamed from disk.
 */
import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { ONE_TIME, PRODUCT_IDS } from "../../shared/tiers";
import { r2Config, objectUrl } from "../../server/features/commerce/r2";
import { signRequest } from "../../server/utils/sigv4";

const args = process.argv.slice(2);
const opt = (k: string) => { const i = args.indexOf(k); return i >= 0 ? args[i + 1] : undefined; };
const DIR = path.resolve(opt("--dir") ?? ".tmp/packs-upload");
const SKIP_BUILD = args.includes("--skip-build");
const FORCE = args.includes("--force");
const DRY = args.includes("--dry-run");

const cfg = r2Config();
if (!cfg && !DRY) {
  console.error("R2 isn't configured: set R2_ACCOUNT_ID, R2_ACCESS_KEY_ID, R2_SECRET_ACCESS_KEY and R2_BUCKET (see docs/DEPLOY.md).");
  process.exit(1);
}

const files = [...new Set(PRODUCT_IDS.flatMap(id => ONE_TIME[id].files.map(f => f.file)))];

if (!SKIP_BUILD) {
  console.log(`Building packs into ${DIR} (several minutes)…`);
  fs.mkdirSync(DIR, { recursive: true });
  const tsx = path.join(process.cwd(), "node_modules", ".bin", process.platform === "win32" ? "tsx.cmd" : "tsx");
  const r = spawnSync(tsx, ["scripts/packs/make-packs.ts", "all", "--split", "--clean", "--out", DIR], { stdio: "inherit" });
  if (r.status !== 0) { console.error("Pack build failed."); process.exit(r.status ?? 1); }
}

const missing = files.filter(f => !fs.existsSync(path.join(DIR, f)));
if (missing.length) {
  console.error(`Missing in ${DIR}: ${missing.join(", ")}. Run without --skip-build, or point --dir at the built zips.`);
  process.exit(1);
}

async function remoteSize(url: string): Promise<number | null> {
  const r = await fetch(url, { method: "HEAD", headers: signRequest(cfg!, { method: "HEAD", url }) });
  if (r.status === 404) return null;
  if (!r.ok) throw new Error(`HEAD ${r.status}`);
  return Number(r.headers.get("content-length") ?? -1);
}

let uploaded = 0, skipped = 0;
for (const f of files) {
  const local = path.join(DIR, f);
  const size = fs.statSync(local).size;
  const mb = (size / 1048576).toFixed(1);
  if (DRY || !cfg) { console.log(`would upload ${f} (${mb} MB)`); continue; }
  const url = objectUrl(cfg, f);
  if (!FORCE && (await remoteSize(url)) === size) { console.log(`= ${f} already in R2 (${mb} MB)`); skipped++; continue; }
  const t = Date.now();
  const headers = signRequest(cfg, { method: "PUT", url, headers: { "content-type": "application/zip", "content-length": String(size) } });
  const res = await fetch(url, {
    method: "PUT", headers,
    body: fs.createReadStream(local) as unknown as BodyInit,
    // Node's fetch needs this to stream a request body.
    duplex: "half",
  } as RequestInit & { duplex: "half" });
  if (!res.ok) { console.error(`✗ ${f}: HTTP ${res.status} ${(await res.text()).slice(0, 300)}`); process.exit(1); }
  console.log(`↑ ${f} (${mb} MB) in ${Math.round((Date.now() - t) / 1000)} s`);
  uploaded++;
}
console.log(DRY ? "Dry run: nothing sent." : `Done: ${uploaded} uploaded, ${skipped} already there. Bucket ${cfg!.bucket}, prefix "${cfg!.prefix}".`);
