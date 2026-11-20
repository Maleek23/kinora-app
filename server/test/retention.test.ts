/**
 * Retention: one active day per person per day, cohorts by sign-up week
 * (day-1 export, back in week 1 and week 4), admins left out, admin-only,
 * deleted with the account.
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

const TMP = fs.mkdtempSync(path.join(os.tmpdir(), "kinora-retention-"));
process.env.NODE_ENV = "test";
process.env.DATA_DIR = TMP;
process.env.SESSION_SECRET = "test-only-session-secret-retention";
process.env.ADMIN_EMAILS = "founder@example.test";
delete process.env.DATABASE_URL; delete process.env.STRIPE_SECRET_KEY; delete process.env.RESEND_API_KEY; delete process.env.ADMIN_STEPUP;

const { default: express } = await import("express");
const { registerRoutes } = await import("../api/routes");
const { installBodyParsers, errorHandler } = await import("../middleware/security");
const { buildRetention, weekOf } = await import("../features/retention/cohorts");
const { activityStore, dayOf } = await import("../features/retention/store");

let server: Server; let base = ""; let ipSeq = 1;
before(async () => {
  const app = express(); installBodyParsers(app);
  const s = await registerRoutes(app); app.use(errorHandler);
  server = s.listen(0); base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});
after(() => { server?.close(); fs.rmSync(TMP, { recursive: true, force: true }); });
function client() {
  let cookie = ""; const ip = `10.11.0.${ipSeq++}`;
  return async (method: string, p: string, body?: unknown) => {
    const r = await fetch(base + p, { method, headers: { "X-Forwarded-For": ip, "Content-Type": "application/json", ...(cookie ? { Cookie: cookie } : {}) }, body: body === undefined ? undefined : JSON.stringify(body) });
    const set = r.headers.get("set-cookie"); if (set) cookie = set.split(";")[0];
    return { status: r.status, body: await r.json().catch(() => null) as any };
  };
}
const PW = "Kinora!Retention2026";
const DAY = 86400000;

test("cohorts: day-1 export, week 1 (days 1-7) and week 4 (days 22-28), only once the window has passed", () => {
  const now = Date.UTC(2026, 10, 19, 12); // Thu 19 Nov 2026
  const t = (daysAgo: number) => now - daysAgo * DAY;
  const users = [
    { id: 1, createdAt: t(40), firstExportAt: t(40) + 3600_000 }, // exported in the first hour
    { id: 2, createdAt: t(40), firstExportAt: t(38) },             // exported on day 2: not day 1
    { id: 3, createdAt: t(30), firstExportAt: null },
    { id: 4, createdAt: t(3), firstExportAt: null },               // too new for week 1
  ];
  const act = [
    { userId: 1, day: dayOf(t(36)) },  // day 4 -> week 1
    { userId: 1, day: dayOf(t(15)) },  // day 25 -> week 4
    { userId: 2, day: dayOf(t(40)) },  // sign-up day only: doesn't count as coming back
    { userId: 3, day: dayOf(t(22)) },  // day 8: just outside week 1
    { userId: 4, day: dayOf(t(0)) },
  ];
  const r = buildRetention(users, act, now);
  const all = r.totals;
  assert.equal(all.signups, 4); assert.equal(all.exportedDay1, 1);
  assert.deepEqual(all.week1, { returned: 1, eligible: 3 });
  assert.deepEqual(all.week4, { returned: 1, eligible: 3 });
  const newest = r.rows[0];
  assert.equal(newest.week, weekOf(t(3))); assert.deepEqual(newest.week1, { returned: 0, eligible: 0 }, "too soon to say");
  assert.deepEqual(r.active, { today: 1, last7: 1, last28: 3 });
  assert.equal(weekOf(Date.UTC(2026, 10, 22)), "2026-11-16", "weeks start on Monday (Sunday 22 Nov is in the week of the 16th)");
});

test("signed-in requests record one active day; the report is admin-only and leaves admins out; deletion forgets", async () => {
  const a = client(), founder = client(), anon = client();
  assert.equal((await a("POST", "/api/register", { email: "ret@example.test", password: PW })).status, 201);
  await founder("POST", "/api/register", { email: "founder@example.test", password: PW });
  for (let i = 0; i < 3; i++) await a("GET", "/api/user");
  await anon("GET", "/api/user");
  await new Promise((res) => setTimeout(res, 50));
  const days = await activityStore.since(dayOf(Date.now()));
  const me = (await a("GET", "/api/user")).body.id;
  assert.deepEqual(days.filter((d) => d.userId === me).map((d) => d.day), [dayOf(Date.now())], "one row for the day, however many requests");

  assert.equal((await a("GET", "/api/admin/retention")).status, 403);
  assert.equal((await anon("GET", "/api/admin/retention")).status, 401);
  const rep = await founder("GET", "/api/admin/retention");
  assert.equal(rep.status, 200, JSON.stringify(rep.body));
  assert.equal(rep.body.totals.signups, 1, "the founder's own account isn't counted");
  assert.equal(rep.body.active.today, 1);

  assert.ok([200, 204].includes((await a("POST", "/api/account/delete", { password: PW, confirm: "DELETE" })).status));
  assert.equal((await activityStore.since("2000-01-01")).filter((d) => d.userId === me).length, 0);
});
