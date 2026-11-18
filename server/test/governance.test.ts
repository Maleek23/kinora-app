/**
 * Founder-only admin: the emailed second check, the audit log and the report.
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

const TMP = fs.mkdtempSync(path.join(os.tmpdir(), "kinora-gov-"));
process.env.NODE_ENV = "test";
process.env.DATA_DIR = TMP;
process.env.SESSION_SECRET = "test-only-session-secret-governance";
process.env.ADMIN_EMAILS = "founder@example.test";
process.env.ADMIN_STEPUP = "on";
delete process.env.DATABASE_URL;
delete process.env.STRIPE_SECRET_KEY;
delete process.env.RESEND_API_KEY;

const { default: express } = await import("express");
const { registerRoutes } = await import("../api/routes");
const { installBodyParsers, errorHandler } = await import("../middleware/security");
const { setAdminCodeSender, governanceWarnings } = await import("../features/admin/governance");

let server: Server; let base = ""; let ipSeq = 1;
const codes: string[] = [];
before(async () => {
  setAdminCodeSender(async (_to, code) => { codes.push(code); return { sent: true }; });
  const app = express(); installBodyParsers(app);
  const s = await registerRoutes(app); app.use(errorHandler);
  server = s.listen(0); base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});
after(() => { server?.close(); fs.rmSync(TMP, { recursive: true, force: true }); });

function client() {
  let cookie = ""; const ip = `10.9.0.${ipSeq++}`;
  return async (method: string, p: string, body?: unknown) => {
    const r = await fetch(base + p, { method, headers: { "Content-Type": "application/json", "X-Forwarded-For": ip, ...(cookie ? { Cookie: cookie } : {}) }, body: body === undefined ? undefined : JSON.stringify(body) });
    const set = r.headers.get("set-cookie"); if (set) cookie = set.split(";")[0];
    let json: any = null; try { json = await r.json(); } catch { /* empty */ }
    return { status: r.status, body: json };
  };
}
const PW = "Kinora!Founder2026";

test("admin needs the founder email AND the emailed code; everything is audited", async () => {
  const founder = client(), other = client();
  assert.equal((await founder("POST", "/api/register", { email: "founder@example.test", password: PW })).status, 201);
  assert.equal((await other("POST", "/api/register", { email: "someone@example.test", password: PW })).status, 201);

  assert.equal((await other("GET", "/api/admin/overview")).status, 403); // not an admin
  const locked = await founder("GET", "/api/admin/overview");
  assert.equal(locked.status, 428); assert.equal(locked.body.code, "stepup_required");

  assert.equal((await founder("POST", "/api/admin/stepup/send")).status, 200);
  const code = codes.at(-1)!;
  assert.match(code, /^\d{6}$/);
  const wrong = code === "000000" ? "111111" : "000000";
  assert.equal((await founder("POST", "/api/admin/stepup/verify", { code: wrong })).status, 400);
  const ok = await founder("POST", "/api/admin/stepup/verify", { code });
  assert.equal(ok.status, 200); assert.ok(ok.body.until);
  assert.equal((await founder("POST", "/api/admin/stepup/verify", { code })).status, 400); // single use

  const ov = await founder("GET", "/api/admin/overview");
  assert.equal(ov.status, 200);
  assert.equal(ov.body.accounts.total, 2);
  assert.ok(ov.body.accounts.byTier.pro >= 1 || ov.body.accounts.byTier.free >= 1);

  const gov = await founder("GET", "/api/admin/governance");
  assert.equal(gov.status, 200);
  assert.deepEqual(gov.body.admins, [{ email: "founder@example.test", registered: true }]);
  const paths = gov.body.audit.map((r: any) => `${r.status} ${r.path} ${r.email ?? "-"}`);
  assert.ok(paths.some((p: string) => p.startsWith("403 /api/admin/overview someone@example.test")), "the refused attempt is logged");
  assert.ok(paths.some((p: string) => p.startsWith("428 /api/admin/overview founder@example.test")));
  assert.ok(paths.some((p: string) => p.startsWith("200 /api/admin/overview founder@example.test")));

  // The founder's account list: everyone, founder as Pro, no secrets; CSV too
  assert.equal((await other("GET", "/api/admin/accounts")).status, 403);
  const acc = await founder("GET", "/api/admin/accounts");
  assert.equal(acc.status, 200);
  assert.deepEqual(acc.body.accounts.map((a: any) => a.email).sort(), ["founder@example.test", "someone@example.test"]);
  const me = acc.body.accounts.find((a: any) => a.email === "founder@example.test");
  assert.equal(me.plan, "pro"); assert.equal(me.admin, true);
  assert.ok(!JSON.stringify(acc.body).includes("password") && !JSON.stringify(acc.body).includes("$2"), "no password hashes");
  const csvRes = await fetch(base + "/api/admin/accounts.csv", { headers: { "X-Forwarded-For": "10.9.0.1" } });
  assert.equal(csvRes.status, 401); // signed out: refused

  // Ending the session's admin access closes it again
  await founder("POST", "/api/admin/stepup/end");
  assert.equal((await founder("GET", "/api/admin/overview")).status, 428);
});

test("too many wrong codes locks the code", async () => {
  const f = client();
  await f("POST", "/api/login", { email: "founder@example.test", password: PW });
  await f("POST", "/api/admin/stepup/send");
  const code = codes.at(-1)!, wrong = code === "123456" ? "654321" : "123456";
  for (let i = 0; i < 5; i++) await f("POST", "/api/admin/stepup/verify", { code: wrong });
  assert.equal((await f("POST", "/api/admin/stepup/verify", { code })).status, 429);
});

test("warnings name what's weak in the setup", () => {
  const w = governanceWarnings({ admins: [{ email: "a@x.test", registered: false }, { email: "b@x.test", registered: true }], emailOn: false, prod: true, db: false, stepupOff: false });
  assert.ok(w.some(s => s.includes("a@x.test") && s.includes("claim")));
  assert.ok(w.some(s => s.includes("second check")));
  assert.ok(w.some(s => s.includes("2 people are admins")));
  assert.ok(w.some(s => s.includes("DATABASE_URL")));
  assert.deepEqual(governanceWarnings({ admins: [{ email: "f@x.test", registered: true }], emailOn: true, prod: true, db: true, stepupOff: false }), []);
});
