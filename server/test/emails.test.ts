/**
 * Email sequences: scheduling, the worker (fake transport: nothing is sent),
 * no duplicates, conditions and nudges, one email per day, the worker lock,
 * unsubscribe (one-click token) and the cron route.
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

const TMP = fs.mkdtempSync(path.join(os.tmpdir(), "kinora-emails-"));
process.env.NODE_ENV = "test";
process.env.DATA_DIR = TMP;
process.env.ADMIN_EMAILS = "admin@example.test";
process.env.SESSION_SECRET = "test-session-secret-for-email-tokens";
process.env.POSTAL_ADDRESS = "1 Test Street, Testville";
process.env.PUBLIC_URL = "https://kinora.test";
process.env.CRON_SECRET = "cron-secret-0123456789";
process.env.RESEND_API_KEY = "re_test_must_never_be_used";
delete process.env.DATABASE_URL;

const { default: express } = await import("express");
const seq = await import("../features/email/sequences");
const { emailStore } = await import("../features/email/sendStore");
const { storage } = await import("../core/storage");
const { channelStore } = await import("../features/channels/store");
const { registerGrowthRoutes } = await import("../features/growth/routes");
const { signupHappened, stepHappened } = await import("../features/channels/hooks");
const { TEMPLATES } = await import("../features/email/sequenceTemplates");

type Sent = { to: string; subject: string; html: string; text: string; headers: Record<string, string> };
const outbox: Sent[] = [];
let failNext = 0;
seq.setEmailTransport({ kind: "fake", async send(m) { if (failNext > 0) { failNext--; throw new Error("provider down"); } outbox.push(m); return { id: `fake_${outbox.length}` }; } });

let server: Server;
let base = "";
before(async () => {
  const app = express();
  app.use(express.json());
  app.use(express.urlencoded({ extended: false }));
  app.use((req, _res, next) => {
    const admin = req.get("x-test-user") === "admin";
    (req as any).user = admin ? { id: 1, email: "admin@example.test", tier: "pro" } : undefined;
    (req as any).isAuthenticated = () => admin;
    next();
  });
  registerGrowthRoutes(app);
  seq.registerEmailSequenceRoutes(app);
  server = app.listen(0);
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});
after(async () => { seq.setEmailTransport(null); server?.close(); await new Promise(r => setTimeout(r, 500)); fs.rmSync(TMP, { recursive: true, force: true }); }); // after batched JSON writes land

const DAY = 86400000;
const T0 = new Date();
const at = (days: number, hours = 0) => new Date(T0.getTime() + days * DAY + hours * 3600000);
const to = (email: string) => outbox.filter(m => m.to === email);

test("templates: every email has the unsubscribe link and postal address placeholders", () => {
  for (const [id, t] of Object.entries(TEMPLATES)) {
    for (const part of [t.html, t.text]) {
      assert.match(part, /\{unsubscribe_link\}/, `${id} unsubscribe`);
      assert.match(part, /\{postal_address\}/, `${id} postal address`);
    }
  }
  const r = seq.renderEmail({ email: "a@example.test", template: "waitlist-1", dedupeKey: "waitlist:waitlist-1:a@example.test" });
  assert.equal(r.subject, "You're on the Kinora list");
  assert.ok(!/\{[a-z_]+\}/.test(r.html) && !/\{[a-z_]+\}/.test(r.text), "all placeholders filled");
  assert.match(r.html, /1 Test Street, Testville/);
  assert.match(r.text, /https:\/\/kinora\.test\/api\/email\/unsubscribe\?e=a%40example\.test&t=/);
  assert.match(r.html, /utm_medium=email/);
  assert.equal(r.headers["List-Unsubscribe-Post"], "List-Unsubscribe=One-Click");
});

test("waitlist: joining schedules W1-W3 once; the worker sends each once, on time, via the fake transport", async () => {
  const join = () => fetch(base + "/api/waitlist", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ email: "wl@example.test", device: "iphone" }) });
  assert.equal((await join()).status, 201);
  assert.equal((await join()).status, 200); // duplicate join
  assert.equal(await seq.scheduleSequence("waitlist", { email: "WL@example.test" }), 0, "scheduling again creates nothing");
  assert.equal((await emailStore.forRecipient({ email: "wl@example.test" })).length, 3);

  await seq.runEmailTick(at(0, 1));
  assert.deepEqual(to("wl@example.test").map(m => m.subject), ["You're on the Kinora list"]);
  await seq.runEmailTick(at(0, 2));
  assert.equal(to("wl@example.test").length, 1, "no duplicate on the next run");
  await seq.runEmailTick(at(3, 1));
  await seq.runEmailTick(at(8, 1));
  await seq.runEmailTick(at(9, 1));
  assert.deepEqual(to("wl@example.test").map(m => m.subject), ["You're on the Kinora list", "The same look, in your editor", "How we check our own LUTs"]);
  const log = await emailStore.forRecipient({ email: "wl@example.test" });
  assert.ok(log.every(r => r.status === "sent" && r.sentAt), "per-user send log");
});

test("nudges: no look after 2 days; look but no export after 3 days; skipped once done", async () => {
  const a = await storage.createUser({ email: "nudge-a@example.test", password: "x", tier: "free" } as any);
  const b = await storage.createUser({ email: "nudge-b@example.test", password: "x", tier: "free" } as any);
  await signupHappened(a, undefined);
  await signupHappened(b, undefined);
  // b applies a look right away (schedules the export nudge), a does nothing.
  await channelStore.markProgress(b.id, "firstLookAt");
  await stepHappened({ userId: b.id, step: "look" });

  await seq.runEmailTick(at(1, 23));
  assert.equal(to(a.email).length + to(b.email).length, 0, "nothing before 2 days");
  await seq.runEmailTick(at(2, 1));
  assert.deepEqual(to(a.email).map(m => m.subject), ["Your first roll is waiting"]);
  assert.equal(to(b.email).length, 0, "b applied a look: no look nudge");
  const bLog = await emailStore.forRecipient({ userId: b.id });
  assert.equal(bLog.find(r => r.template === "nudge-look")!.error, "already applied a look");
  await seq.runEmailTick(at(3, 1));
  assert.deepEqual(to(b.email).map(m => m.subject), ["Take your look with you"]);

  // c: look then export before the nudge is due → skipped.
  const c = await storage.createUser({ email: "nudge-c@example.test", password: "x", tier: "free" } as any);
  await signupHappened(c, undefined);
  await channelStore.markProgress(c.id, "firstLookAt");
  await stepHappened({ userId: c.id, step: "look" });
  await channelStore.markProgress(c.id, "firstExportAt");
  await seq.runEmailTick(at(4, 1));
  assert.equal(to(c.email).length, 0);
  const cLog = await emailStore.forRecipient({ userId: c.id });
  assert.deepEqual(cLog.map(r => r.status).sort(), ["skipped", "skipped"]);
});

test("one sequence email per address per day; failures retry, then fail", async () => {
  await seq.scheduleSequence("pack", { email: "twice@example.test", key: "u9:pack_starter" }, at(5));
  await seq.scheduleSequence("waitlist", { email: "twice@example.test" }, at(10));
  // Both the pack email and W1 are due at day 10.
  await seq.runEmailTick(at(10, 1));
  assert.equal(to("twice@example.test").length, 1, "the second waits a day");
  await seq.runEmailTick(at(10, 2));
  assert.equal(to("twice@example.test").length, 1);
  await seq.runEmailTick(at(11, 2));
  assert.equal(to("twice@example.test").length, 2);

  // Drain everything else that is due, so the failure below hits the retry email.
  for (const d of [13, 14, 15, 16, 17, 18, 19]) await seq.runEmailTick(at(d, 3));
  failNext = 1;
  await emailStore.schedule({ dedupeKey: "test:retry", userId: null, email: "retry@example.test", sequence: "pack", template: "lutpack-2", dueAt: at(20) });
  const r1 = await seq.runEmailTick(at(20, 1));
  assert.equal(r1.postponed, 1);
  await seq.runEmailTick(at(20, 2));
  assert.equal(to("retry@example.test").length, 1, "sent on retry");
});

test("worker lock: a second worker doesn't run while the first holds the lease", async () => {
  assert.equal(await emailStore.acquireLock("email-worker", "someone-else", 60000), true);
  const r = await seq.runEmailTick(new Date());
  assert.equal(r.ran, false);
  await emailStore.releaseLock("email-worker", "someone-else");
  assert.equal((await seq.runEmailTick(new Date())).ran, true);
});

test("unsubscribe: bad token refused; GET shows one button; POST suppresses and cancels pending", async () => {
  const email = "unsub@example.test";
  await seq.scheduleSequence("waitlist", { email }, at(30));
  const bad = await fetch(`${base}/api/email/unsubscribe?e=${encodeURIComponent(email)}&t=nope`);
  assert.equal(bad.status, 400);
  const link = new URL(seq.unsubscribeUrl(email));
  const page = await fetch(base + link.pathname + link.search);
  assert.equal(page.status, 200);
  assert.match(await page.text(), /data-testid="unsubscribe-confirm"/);
  assert.equal(await emailStore.isSuppressed(email), false, "GET alone doesn't unsubscribe (mail scanners prefetch links)");
  // Mail apps' one-click: POST with List-Unsubscribe=One-Click.
  const done = await fetch(base + link.pathname + link.search, { method: "POST", headers: { "content-type": "application/x-www-form-urlencoded" }, body: "List-Unsubscribe=One-Click" });
  assert.equal(done.status, 200);
  assert.equal(await emailStore.isSuppressed(email), true);
  await seq.runEmailTick(at(31));
  assert.equal(to(email).length, 0);
  assert.ok((await emailStore.forRecipient({ email })).every(r => r.status === "skipped"));
  // A token for one address doesn't work for another.
  const other = await fetch(`${base}/api/email/unsubscribe?e=${encodeURIComponent("victim@example.test")}&t=${seq.unsubscribeToken(email)}`, { method: "POST" });
  assert.equal(other.status, 400);
});

test("cron route: needs CRON_SECRET; runs the worker; admin log is admin-only", async () => {
  assert.equal((await fetch(base + "/api/cron/email")).status, 401);
  assert.equal((await fetch(base + "/api/cron/email?key=wrong-secret-0123456")).status, 401);
  const ok = await fetch(base + "/api/cron/email", { headers: { authorization: "Bearer cron-secret-0123456789" } });
  assert.equal(ok.status, 200);
  assert.equal((await ok.json()).ran, true);
  assert.equal((await fetch(base + "/api/admin/emails")).status, 401);
  const admin = await fetch(base + "/api/admin/emails?email=wl@example.test", { headers: { "x-test-user": "admin" } });
  assert.equal(admin.status, 200);
  const j = await admin.json();
  assert.equal(j.transport, "fake");
  assert.equal(j.sends.length, 3);
});

test("default transport in tests is log-only even with RESEND_API_KEY set", async () => {
  seq.setEmailTransport(null);
  const before = outbox.length;
  await emailStore.schedule({ dedupeKey: "test:log-only", userId: null, email: "logonly@example.test", sequence: "pack", template: "lutpack-2", dueAt: at(40) });
  const r = await seq.runEmailTick(at(40, 1));
  assert.equal(r.logged, 1);
  assert.equal(r.sent, 0);
  assert.equal(outbox.length, before);
  assert.equal((await emailStore.forRecipient({ email: "logonly@example.test" }))[0].status, "logged");
});
