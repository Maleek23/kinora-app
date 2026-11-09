/**
 * A/B experiments: deterministic assignment, the env switches, DNT/GPC
 * (default variant, no events), exposure validation, conversion attribution
 * and the /admin statistics.
 *
 *   npm run test:server
 */
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import type { AddressInfo } from "node:net";
import type { Server } from "node:http";

const TMP = fs.mkdtempSync(path.join(os.tmpdir(), "kinora-exp-"));
process.env.NODE_ENV = "test";
process.env.DATA_DIR = TMP;
process.env.ADMIN_EMAILS = "admin@example.test";
process.env.EXPERIMENTS = "landing_headline";
delete process.env.EXPERIMENTS_OFF;
delete process.env.DATABASE_URL;

const { default: express } = await import("express");
const exp = await import("@shared/experiments");
const { registerGrowthRoutes } = await import("../features/growth/routes");

let server: Server;
let base = "";
before(() => {
  const app = express();
  app.use(express.json());
  app.use((req, _res, next) => {
    const admin = req.get("x-test-admin") === "1";
    (req as any).user = admin ? { id: 1, email: "admin@example.test" } : undefined;
    (req as any).isAuthenticated = () => admin;
    next();
  });
  registerGrowthRoutes(app);
  server = app.listen(0);
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});
after(() => { server?.close(); fs.rmSync(TMP, { recursive: true, force: true }); });

const post = (body: unknown, headers: Record<string, string> = {}) =>
  fetch(base + "/api/events", { method: "POST", headers: { "Content-Type": "application/json", ...headers }, body: JSON.stringify(body) });

test("assignment is deterministic, close to an even split, and independent per experiment", () => {
  const id = "1b3c5d7e-aaaa-4bbb-8ccc-0123456789ab";
  assert.equal(exp.assignVariant("landing_headline", id), exp.assignVariant("landing_headline", id));
  const counts: Record<string, number> = {};
  let same = 0;
  for (let i = 0; i < 20000; i++) {
    const a = `anon-${i}-${(i * 7919) % 104729}`;
    const v = exp.assignVariant("landing_headline", a);
    counts[v] = (counts[v] ?? 0) + 1;
    if ((v === "control") === (exp.assignVariant("landing_cta", a) === "control")) same++;
  }
  assert.ok(Math.abs(counts.control / 20000 - 0.5) < 0.02, JSON.stringify(counts));
  // Independent experiments agree about half the time, not always.
  assert.ok(Math.abs(same / 20000 - 0.5) < 0.03, String(same));
  // Known values, so a change to the hash (which would reshuffle everyone) fails loudly.
  assert.equal(exp.hash32(""), 2872998923);
  assert.equal(exp.hash32("landing_headline:abc"), 1053481569);
  // IDs that differ only at the end still spread across variants.
  const near = ["x-1", "x-2", "x-3", "x-4", "x-5", "x-6", "x-7", "x-8"].map(a => exp.assignVariant("landing_headline", a));
  assert.ok(new Set(near).size === 2, near.join(","));
});

test("all experiments are off by default; EXPERIMENTS and EXPERIMENTS_OFF switch them", () => {
  assert.deepEqual(exp.activeExperiments({}), []);
  for (const id of exp.EXPERIMENT_IDS) assert.equal(exp.EXPERIMENTS[id].enabled, false);
  assert.deepEqual(exp.activeExperiments({ EXPERIMENTS: "landing_cta, nope" }), ["landing_cta"]);
  assert.deepEqual(exp.activeExperiments({ EXPERIMENTS: "all", EXPERIMENTS_OFF: "landing_cta" }), ["landing_headline", "plans_billing_default"]);
  assert.equal(exp.defaultVariant("plans_billing_default"), "yearly_first");
});

test("DNT/GPC in the browser: default variant, no exposure event", async () => {
  const sent: string[] = [];
  const store = new Map<string, string>();
  const g = globalThis as any;
  Object.defineProperty(globalThis, "navigator", { value: { doNotTrack: "1" }, configurable: true });
  g.window = globalThis;
  g.localStorage = { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v) };
  g.location = { pathname: "/welcome" };
  const realFetch = g.fetch;
  g.fetch = async (url: string) => { sent.push(String(url)); return new Response(JSON.stringify({ active: ["landing_headline", "landing_cta"] })); };
  try {
    const client = await import("../../client/src/lib/experiments");
    await client.loadExperiments(50);
    // Make sure some ID would have been put in the non-default variant without DNT.
    for (let i = 0; i < 50; i++) {
      store.set("kinora.aid", `dnt-test-${i}-abcdef`);
      assert.equal(client.getVariant("landing_headline"), "control");
      assert.equal(client.inExperiment("landing_headline"), false);
    }
    assert.deepEqual(sent, [], "nothing fetched or sent under DNT");
    // GPC alone does the same.
    Object.defineProperty(globalThis, "navigator", { value: { globalPrivacyControl: true }, configurable: true });
    assert.equal(client.inExperiment("landing_cta"), false);
  } finally {
    g.fetch = realFetch;
  }
  // The server drops events sent with DNT or GPC anyway.
  const r = await post({ name: "experiment_exposure", anonId: "dnt-browser-0001", experiment: "landing_headline", variant: "benefit" }, { DNT: "1" });
  assert.equal(r.status, 204);
  const r2 = await post({ name: "experiment_exposure", anonId: "gpc-browser-0001", experiment: "landing_headline", variant: "benefit" }, { "Sec-GPC": "1" });
  assert.equal(r2.status, 204);
});

test("exposures are accepted only for experiments that are on, with a real variant", async () => {
  assert.equal((await post({ name: "experiment_exposure", anonId: "browser-x-0001", experiment: "landing_cta", variant: "try_it" })).status, 400);
  assert.equal((await post({ name: "experiment_exposure", anonId: "browser-x-0001", experiment: "landing_headline", variant: "nope" })).status, 400);
  assert.equal((await post({ name: "experiment_exposure", anonId: "browser-x-0001" })).status, 400);
  assert.equal((await post({ name: "landing_view", anonId: "browser-x-0001", experiment: "landing_headline", variant: "control" })).status, 400);
  const r = await fetch(base + "/api/experiments");
  assert.deepEqual(await r.json(), { active: ["landing_headline"] });
});

test("admin view attributes conversions after exposure and guards small samples", async () => {
  const expose = (anonId: string, variant: string) => post({ name: "experiment_exposure", anonId, experiment: "landing_headline", variant });
  const convert = (anonId: string) => post({ name: "open_kinora_click", anonId });
  await convert("early-converter-01"); // converted before seeing anything: not counted
  await new Promise(r => setTimeout(r, 10));
  await expose("early-converter-01", "control");
  await expose("ctl-browser-0001", "control"); await convert("ctl-browser-0001");
  await expose("ben-browser-0001", "benefit"); await convert("ben-browser-0001");
  await expose("ben-browser-0002", "benefit");
  await expose("both-browser-001", "control"); await expose("both-browser-001", "benefit"); // saw both: left out
  assert.equal((await fetch(base + "/api/admin/experiments")).status, 401);
  const r = await fetch(base + "/api/admin/experiments", { headers: { "x-test-admin": "1" } });
  const { experiments } = await r.json();
  const h = experiments.find((e: any) => e.id === "landing_headline");
  assert.equal(h.active, true);
  const [ctl, ben] = h.variants;
  assert.deepEqual([ctl.variant, ctl.exposures, ctl.conversions], ["control", 2, 1]);
  assert.deepEqual([ben.variant, ben.exposures, ben.conversions], ["benefit", 2, 1]);
  assert.equal(ctl.comparison, null);
  assert.equal(ben.comparison.status, "not_enough_data");
  assert.equal(experiments.find((e: any) => e.id === "landing_cta").active, false);
});

test("stats: normal CDF, two-proportion z-test, the data guard, sample size", () => {
  assert.ok(Math.abs(exp.normalCdf(1.959964) - 0.975) < 1e-6);
  assert.ok(Math.abs(exp.normalCdf(0) - 0.5) < 1e-9);
  assert.ok(Math.abs(exp.normalCdf(-1) - 0.158655) < 1e-6);
  const c = exp.compareProportions(100, 1000, 130, 1000);
  assert.equal(c.status, "ok");
  if (c.status !== "ok") return;
  assert.ok(Math.abs(c.z - 2.1027) < 0.001, String(c.z));
  assert.ok(Math.abs(c.pValue - 0.0355) < 0.001, String(c.pValue));
  assert.ok(Math.abs(c.lift - 0.3) < 1e-9);
  assert.equal(c.significant, true);
  assert.equal(c.winner, "variant");
  const flat = exp.compareProportions(100, 1000, 104, 1000);
  assert.equal(flat.status === "ok" && flat.significant, false);
  const small = exp.compareProportions(5, 50, 9, 50);
  assert.deepEqual(small, { status: "not_enough_data", needExposures: 150, needConversions: 5 });
  // 10% base rate, +20% relative lift: about 3,800 per arm.
  const n = exp.sampleSizePerArm(0.1, 0.2);
  assert.ok(n > 3700 && n < 3900, String(n));
});
