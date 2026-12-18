#!/usr/bin/env node
/**
 * Fast end-to-end smoke test for CI: starts the production server, then drives
 * a headless Chromium through the paths that must never break.
 *
 *   npm run build && npm run ci:smoke
 *
 * Checks: /api/health, the landing page, Develop with the sample photo, one
 * export (Cube LUT 33, parsed and size-checked) and the help centre. Fails on
 * any uncaught page error.
 *
 * Environment (all optional):
 *   BASE            test a server that's already running instead of starting one
 *   PORT            port for the server this script starts (default 6610)
 *   CHROMIUM_PATH   a Chromium binary; default is Playwright's own download
 *                   (npx playwright-core install chromium)
 *   SMOKE_OUT       folder for screenshots and the downloaded LUT (default .tmp/smoke)
 */
import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright-core";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const PORT = Number(process.env.PORT || 6610);
const BASE = (process.env.BASE || `http://127.0.0.1:${PORT}`).replace(/\/$/, "");
const OUT = path.resolve(ROOT, process.env.SMOKE_OUT || ".tmp/smoke");
fs.mkdirSync(OUT, { recursive: true });

const results = [];
const errors = [];
let server = null;

async function step(name, fn) {
  const t = Date.now();
  try { await fn(); results.push({ ok: true, name, ms: Date.now() - t }); console.log(`PASS ${name} (${Date.now() - t} ms)`); }
  catch (e) { results.push({ ok: false, name, ms: Date.now() - t }); console.log(`FAIL ${name}: ${String(e?.message || e).split("\n")[0]}`); }
}

async function waitForHealth(timeoutMs = 60000) {
  const until = Date.now() + timeoutMs;
  while (Date.now() < until) {
    try { const r = await fetch(`${BASE}/api/health`); if (r.ok) return; } catch { /* not up yet */ }
    if (server && server.exitCode !== null) throw new Error(`server exited with code ${server.exitCode}`);
    await new Promise(r => setTimeout(r, 500));
  }
  throw new Error(`no answer from ${BASE}/api/health after ${timeoutMs / 1000} s`);
}

function startServer() {
  if (!fs.existsSync(path.join(ROOT, "dist/index.js"))) throw new Error("dist/index.js is missing: run npm run build first");
  const env = {
    ...process.env,
    NODE_ENV: "production",
    PORT: String(PORT),
    // Dummy values: the smoke test needs no real secrets, database or Stripe.
    SESSION_SECRET: process.env.SESSION_SECRET || "ci-smoke-not-a-secret",
    DATA_DIR: path.join(OUT, "data"),
  };
  delete env.DATABASE_URL;
  server = spawn(process.execPath, ["dist/index.js"], { cwd: ROOT, env, stdio: ["ignore", "pipe", "pipe"] });
  const log = fs.createWriteStream(path.join(OUT, "server.log"));
  server.stdout.pipe(log); server.stderr.pipe(log);
}

let browser;
try {
  if (!process.env.BASE) startServer();
  await waitForHealth();

  await step("api: /api/health", async () => {
    const r = await fetch(`${BASE}/api/health`);
    const j = await r.json();
    if (!r.ok || j.ok !== true) throw new Error(`health: ${r.status} ${JSON.stringify(j)}`);
  });

  browser = await chromium.launch({
    executablePath: process.env.CHROMIUM_PATH || undefined,
    // Software WebGL so Develop's renderer works on GPU-less CI machines.
    args: ["--no-sandbox", "--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader"],
  });
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 }, acceptDownloads: true });
  const page = await ctx.newPage();
  page.on("pageerror", e => errors.push(`JS error on ${page.url().replace(BASE, "")}: ${e.message.split("\n")[0]}`));
  page.on("response", r => {
    const u = r.url();
    if (u.startsWith(BASE) && r.status() >= 500) errors.push(`HTTP ${r.status()} ${r.request().method()} ${u.replace(BASE, "")}`);
  });

  await step("landing loads", async () => {
    const r = await page.goto(`${BASE}/`, { waitUntil: "domcontentloaded", timeout: 60000 });
    if (!r || r.status() !== 200) throw new Error(`status ${r?.status()}`);
    await page.getByTestId("landing-start").first().waitFor({ timeout: 30000 });
    const title = await page.title();
    if (!/Kinora/i.test(title)) throw new Error(`title is "${title}"`);
    await page.screenshot({ path: path.join(OUT, "landing.png") });
  });

  await step("develop: sample photo, then export a Cube LUT", async () => {
    await page.goto(`${BASE}/lab`, { waitUntil: "domcontentloaded", timeout: 60000 });
    await page.getByText("Try the sample photo").first().click({ timeout: 30000 });
    await page.getByTestId("lab-export").waitFor({ timeout: 60000 });
    await page.waitForTimeout(1000);
    await page.getByTestId("lab-export").click();
    // Export opens on Save photo; switch the dial to the LUT target first.
    await page.getByTestId("export-to-lut").click();
    const [dl] = await Promise.all([
      page.waitForEvent("download", { timeout: 90000 }),
      page.getByTestId("export-go").click(),
    ]);
    const file = path.join(OUT, dl.suggestedFilename() || "smoke.cube");
    await dl.saveAs(file);
    const text = fs.readFileSync(file, "utf8");
    if (!/^LUT_3D_SIZE 33$/m.test(text)) throw new Error("download has no LUT_3D_SIZE 33 line");
    const rows = text.split("\n").filter(l => /^-?\d*\.?\d+(e-?\d+)?\s+-?\d*\.?\d+(e-?\d+)?\s+-?\d*\.?\d+(e-?\d+)?\s*$/i.test(l.trim()));
    if (rows.length !== 33 ** 3) throw new Error(`expected ${33 ** 3} rows, got ${rows.length}`);
    await page.screenshot({ path: path.join(OUT, "develop-export.png") });
  });

  await step("help centre loads and searches", async () => {
    await page.goto(`${BASE}/help`, { waitUntil: "domcontentloaded", timeout: 60000 });
    await page.getByTestId("help-page").waitFor({ timeout: 30000 });
    await page.getByTestId("help-search").fill("D-Log M");
    await page.getByText("How do I use Kinora with DJI D-Log M?").waitFor({ timeout: 5000 });
  });

  await step("no uncaught page errors or 5xx responses", async () => {
    if (errors.length) throw new Error(errors.slice(0, 5).join(" | "));
  });
} catch (e) {
  results.push({ ok: false, name: "setup" });
  console.log(`FAIL setup: ${e?.message || e}`);
} finally {
  await browser?.close().catch(() => {});
  if (server) server.kill("SIGTERM");
}

const failed = results.filter(r => !r.ok);
console.log(`\n${results.length - failed.length}/${results.length} smoke checks passed. Artefacts: ${path.relative(ROOT, OUT) || OUT}`);
process.exit(failed.length ? 1 : 0);
