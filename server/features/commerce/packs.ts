import fs from "node:fs";
import path from "node:path";
import { spawn } from "node:child_process";
import { ONE_TIME, type ProductId, type PackFile } from "@shared/tiers";
import { logger } from "../../utils/logger";
import { r2Configured } from "./r2";

/**
 * The pack cache: server-built zips that /api/downloads streams to buyers.
 *
 * Zips live in PACKS_DIR (default <DATA_DIR>/packs) and are never committed to
 * git. Fill it either way:
 *  - ahead of time:  npm run packs -- all --split --clean --out $PACKS_DIR
 *  - or let the server build on the first download request (or at start with
 *    PACKS_BUILD_ON_START=true). The build runs the same pack builder through
 *    tsx in a child process, holds a lock file so only one build per pack runs
 *    (also across processes sharing the disk), writes into a work folder and
 *    moves finished zips into place, so a half-written zip is never served.
 *    Set PACKS_AUTO_BUILD=false to turn this off.
 *
 * Disk: about 1 GB of zips once built (Starter ~210 MB, Cine Print ~330 MB
 * whole plus ~330 MB split per input); about 2.5 GB free while a build runs.
 * A full build takes several minutes of one CPU core.
 */

export type BuildName = "resolve" | "cineprint";

export function packsDir(): string {
  if (process.env.PACKS_DIR) return path.resolve(process.env.PACKS_DIR);
  return path.join(process.env.DATA_DIR || path.join(process.cwd(), "data"), "packs");
}

export function packFile(product: ProductId, fileId: string): PackFile | null {
  return ONE_TIME[product]?.files.find(f => f.id === fileId) ?? null;
}

export function fileStatus(f: PackFile): { ready: boolean; bytes: number | null } {
  // On R2 the zips were uploaded ahead of time (npm run packs:upload); the size shown is the pack's listed size.
  if (r2Configured()) return { ready: true, bytes: f.sizeMb ? Math.round(f.sizeMb * 1024 * 1024) : null };
  try {
    const st = fs.statSync(path.join(packsDir(), f.file));
    return { ready: st.isFile() && st.size > 0, bytes: st.size };
  } catch {
    return { ready: false, bytes: null };
  }
}

export function pathOf(f: PackFile): string {
  return path.join(packsDir(), f.file);
}

// ---------------------------------------------------------------- building

const running = new Map<BuildName, Promise<boolean>>();
const LOCK_STALE_MS = 3 * 60 * 60 * 1000;

const tsxBin = () => path.join(process.cwd(), "node_modules", ".bin", process.platform === "win32" ? "tsx.cmd" : "tsx");
const builderScript = () => path.join(process.cwd(), "scripts", "packs", "make-packs.ts");

/** True when this server can build packs itself (dev dependencies and the builder are present, and it isn't turned off). */
export function canBuild(): boolean {
  if (r2Configured()) return false; // packs live in R2: never build on the web server
  if (process.env.PACKS_AUTO_BUILD === "false" || process.env.NODE_ENV === "test") return false;
  return fs.existsSync(tsxBin()) && fs.existsSync(builderScript());
}

export function isBuilding(name: BuildName): boolean {
  if (running.has(name)) return true;
  try {
    const st = fs.statSync(path.join(packsDir(), `.build-${name}.lock`));
    return Date.now() - st.mtimeMs < LOCK_STALE_MS;
  } catch {
    return false;
  }
}

/**
 * Build one half of the packs into the cache, once. Resolves true when the
 * zips are in place. Concurrent callers share one build; another process
 * holding the lock makes this return false straight away (try again later).
 */
export function buildPacks(name: BuildName): Promise<boolean> {
  const existing = running.get(name);
  if (existing) return existing;
  if (!canBuild()) return Promise.resolve(false);
  const dir = packsDir();
  fs.mkdirSync(dir, { recursive: true });
  const lock = path.join(dir, `.build-${name}.lock`);
  try {
    const st = fs.statSync(lock);
    if (Date.now() - st.mtimeMs < LOCK_STALE_MS) return Promise.resolve(false);
    fs.rmSync(lock, { force: true }); // stale: a build died without cleaning up
  } catch { /* no lock */ }
  try {
    fs.writeFileSync(lock, JSON.stringify({ pid: process.pid, started: new Date().toISOString() }), { flag: "wx" });
  } catch {
    return Promise.resolve(false); // someone else just took it
  }

  const work = path.join(dir, `.work-${name}`);
  fs.rmSync(work, { recursive: true, force: true });
  const job = new Promise<boolean>((resolve) => {
    console.log(`[packs] building ${name} into ${dir}`);
    const t = Date.now();
    const child = spawn(tsxBin(), [builderScript(), name, "--split", "--clean", "--out", work], { cwd: process.cwd(), stdio: ["ignore", "ignore", "pipe"] });
    let err = "";
    child.stderr.on("data", (d) => { err = (err + d).slice(-4000); });
    const finish = (ok: boolean) => {
      try {
        if (ok) {
          for (const f of fs.readdirSync(work)) if (f.endsWith(".zip")) fs.renameSync(path.join(work, f), path.join(dir, f));
          console.log(`[packs] ${name} built in ${Math.round((Date.now() - t) / 1000)} s`);
        } else {
          console.error(`[packs] ${name} build failed:`, err);
        }
      } catch (e) {
        console.error("[packs] moving zips failed", e);
        ok = false;
      }
      fs.rmSync(work, { recursive: true, force: true });
      fs.rmSync(lock, { force: true });
      running.delete(name);
      resolve(ok);
    };
    child.on("error", () => finish(false));
    child.on("exit", (code) => finish(code === 0));
  });
  running.set(name, job);
  return job;
}

/** Optional warm-up at start (PACKS_BUILD_ON_START=true): build whatever is missing, one at a time. */
export async function warmPackCache(): Promise<void> {
  if (process.env.PACKS_BUILD_ON_START !== "true" || !canBuild()) return;
  for (const name of ["resolve", "cineprint"] as BuildName[]) {
    const missing = Object.values(ONE_TIME).some(p => p.build === name && p.files.some(f => !fileStatus(f).ready));
    if (missing) await buildPacks(name);
  }
}
