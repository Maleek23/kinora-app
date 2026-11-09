/**
 * Channel attribution: the channel mapping, the cost-per-sign-up flag, and the
 * path from a UTM visit through sign-up, first look, export and a payment into
 * the admin Channels table. DNT/GPC visits only add to an "unknown" count.
 * File-store fallback in a temp folder; no network.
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

const TMP = fs.mkdtempSync(path.join(os.tmpdir(), "kinora-channels-"));
process.env.NODE_ENV = "test";
process.env.DATA_DIR = TMP;
process.env.ADMIN_EMAILS = "admin@example.test";
delete process.env.DATABASE_URL;
delete process.env.SIGNUP_COST_LIMIT;

const { channelFor, signupCost, buildUtmLink, normalizeRef, isChannel, monthOf } = await import("@shared/attribution");
const { default: express } = await import("express");
const { registerChannelRoutes, setReferralCodeCheck } = await import("../features/channels/routes");
const { registerGrowthRoutes } = await import("../features/growth/routes");
const { signupHappened, paymentHappened } = await import("../features/channels/hooks");
const { buildChannelRows } = await import("../features/channels/report");

// ---------------------------------------------------------------- mapping

test("channel mapping: UTM sources, referrer hosts, ref codes, direct", () => {
  const cases: [Parameters<typeof channelFor>[0], string][] = [
    [{ utmSource: "tiktok" }, "tiktok"],
    [{ utmSource: "TikTok", utmMedium: "social" }, "tiktok"],
    [{ utmSource: "ig" }, "instagram"],
    [{ utmSource: "instagram.com" }, "instagram"],
    [{ utmSource: "youtube" }, "youtube"],
    [{ utmSource: "yt" }, "youtube"],
    [{ utmSource: "reddit" }, "reddit"],
    [{ utmSource: "twitter" }, "x"],
    [{ utmSource: "x" }, "x"],
    [{ utmSource: "google" }, "seo"],
    [{ utmSource: "producthunt" }, "producthunt"],
    [{ utmSource: "hn" }, "hn"],
    [{ utmSource: "newsletter" }, "email"],
    [{ utmMedium: "email" }, "email"],
    [{ referrerHost: "www.tiktok.com" }, "tiktok"],
    [{ referrerHost: "l.instagram.com" }, "instagram"],
    [{ referrerHost: "m.youtube.com" }, "youtube"],
    [{ referrerHost: "youtu.be" }, "youtube"],
    [{ referrerHost: "old.reddit.com" }, "reddit"],
    [{ referrerHost: "t.co" }, "x"],
    [{ referrerHost: "www.google.co.uk" }, "seo"],
    [{ referrerHost: "duckduckgo.com" }, "seo"],
    [{ referrerHost: "www.producthunt.com" }, "producthunt"],
    [{ referrerHost: "news.ycombinator.com" }, "hn"],
    [{ referrerHost: "mail.google.com" }, "email"],
    [{ referrerHost: "someblog.example" }, "other"],
    [{ utmSource: "mystery-forum" }, "other"],
    [{}, "direct"],
    [{ referrerHost: "not a host" }, "direct"],
    // A ref code wins over everything else: a creator code unless it's a member's referral code.
    [{ ref: "MayaShoots", utmSource: "tiktok" }, "creator:mayashoots"],
  ];
  for (const [s, want] of cases) assert.equal(channelFor(s), want, JSON.stringify(s));
  assert.equal(channelFor({ ref: "k7f3q9ab" }, true), "referral");
  assert.equal(normalizeRef("<script>"), null);
  assert.equal(normalizeRef("a"), null);
  assert.ok(isChannel("creator:maya") && isChannel("tiktok") && isChannel("unknown"));
  assert.ok(!isChannel("creator:<x>") && !isChannel("myspace"));
  assert.equal(buildUtmLink("https://kinorafilm.com/welcome", { source: "TikTok", medium: "social", campaign: "Tokyo Film" }),
    "https://kinorafilm.com/welcome?utm_source=tiktok&utm_medium=social&utm_campaign=tokyo-film");
});

test("cost per sign-up: flagged above $2.75 by default, configurable", () => {
  assert.deepEqual(signupCost(0, 10), { costPerSignup: 0, overLimit: false });
  assert.deepEqual(signupCost(0, 0), { costPerSignup: null, overLimit: false });
  assert.deepEqual(signupCost(2750, 10), { costPerSignup: 2.75, overLimit: false }); // exactly at the limit is fine
  assert.deepEqual(signupCost(2760, 10), { costPerSignup: 2.76, overLimit: true });
  assert.deepEqual(signupCost(5000, 0), { costPerSignup: null, overLimit: true }); // spend with no sign-ups
  assert.deepEqual(signupCost(3500, 10, 4), { costPerSignup: 3.5, overLimit: false });
  assert.deepEqual(signupCost(3500, 10, 3), { costPerSignup: 3.5, overLimit: true });
});

test("report rows: first vs last touch, paid in month, unknown row", () => {
  const from = new Date("2026-11-01T00:00:00Z"), to = new Date("2026-12-01T00:00:00Z"), at = new Date("2026-11-05T00:00:00Z");
  const v = (anonId: string, first: string, last: string, userId: number | null) => ({
    anonId, firstChannel: first, lastChannel: last, firstAt: at, lastAt: at, userId, signedUpAt: userId ? at : null, firstLookAt: at, firstExportAt: null,
    firstSource: null, firstMedium: null, firstCampaign: null, firstRef: null, firstReferrer: null, firstLanding: null, lastSource: null, lastMedium: null, lastCampaign: null, lastRef: null,
  });
  const visitors = [v("a1", "tiktok", "reddit", 1), v("a2", "tiktok", "tiktok", null)];
  const input = {
    from, to, limit: 2.75, visitors, payerVisitors: [visitors[0]],
    payments: [{ sourceId: "in_1", userId: 1, kind: "invoice" as const, amountCents: 3999, currency: "usd", createdAt: at }, { sourceId: "cs_x", userId: 99, kind: "one_time" as const, amountCents: 2400, currency: "usd", createdAt: at }],
    firstPayments: new Map([[1, at], [99, new Date("2026-10-01T00:00:00Z")]]),
    unknown: { visits: 3, signups: 1 }, spend: { tiktok: 1000, youtube: 500 },
  };
  const first = buildChannelRows({ ...input, model: "first" });
  const tt = first.rows.find(r => r.channel === "tiktok")!;
  assert.deepEqual([tt.visits, tt.signups, tt.activations, tt.paid, tt.revenueCents, tt.spendCents], [2, 1, 2, 1, 3999, 1000]);
  assert.deepEqual([tt.costPerSignup, tt.overLimit], [10, true]);
  const yt = first.rows.find(r => r.channel === "youtube")!;
  assert.equal(yt.overLimit, true, "spend with no sign-ups is flagged");
  const unk = first.rows.find(r => r.channel === "unknown")!;
  assert.deepEqual([unk.visits, unk.signups, unk.paid, unk.revenueCents], [3, 1, 0, 2400], "an unlinked payer whose first payment was earlier");
  assert.equal(first.rows.at(-1)!.channel, "unknown");
  assert.equal(first.totals.revenueCents, 6399);
  const last = buildChannelRows({ ...input, model: "last" });
  assert.equal(last.rows.find(r => r.channel === "reddit")!.signups, 1);
  assert.equal(last.rows.find(r => r.channel === "tiktok")!.signups, 0);
});

// ---------------------------------------------------------------- routes

type U = { id: number; email: string; tier: string };
const users: Record<string, U> = {
  admin: { id: 1, email: "admin@example.test", tier: "pro" },
  maya: { id: 301, email: "maya@example.test", tier: "free" },
  dnt: { id: 302, email: "dnt@example.test", tier: "free" },
  plain: { id: 303, email: "plain@example.test", tier: "free" },
};
let server: Server;
let base = "";
before(async () => {
  const app = express();
  app.use(express.json());
  app.use((req, _res, next) => {
    const u = users[String(req.get("x-test-user") ?? "")];
    (req as any).user = u ? { ...u, password: "" } : undefined;
    (req as any).isAuthenticated = () => !!u;
    next();
  });
  setReferralCodeCheck(async (code) => code === "friendcode1");
  registerGrowthRoutes(app);
  registerChannelRoutes(app);
  server = app.listen(0);
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});
after(async () => { server?.close(); await new Promise(r => setTimeout(r, 500)); fs.rmSync(TMP, { recursive: true, force: true }); }); // after batched JSON writes land

const call = (p: string, o: { user?: string; body?: unknown; headers?: Record<string, string> } = {}) =>
  fetch(base + p, { method: o.body !== undefined ? "POST" : "GET", headers: { "content-type": "application/json", ...(o.user ? { "x-test-user": o.user } : {}), ...(o.headers ?? {}) }, body: o.body !== undefined ? JSON.stringify(o.body) : undefined });

const MONTH = monthOf(new Date());
async function report(model = "first") {
  const r = await call(`/api/admin/channels?month=${MONTH}&model=${model}`, { user: "admin" });
  assert.equal(r.status, 200);
  return (await r.json()) as { rows: { channel: string; visits: number; signups: number; activations: number; firstExports: number; paid: number; revenueCents: number; costPerSignup: number | null; overLimit: boolean }[]; limit: number };
}

test("touch → sign-up → first look → export → payment lands in the Channels table", async () => {
  const anon = "maya-browser-0001";
  assert.equal((await call("/api/attribution/touch", { body: { anonId: anon, utmSource: "tiktok", utmMedium: "social", utmCampaign: "tokyo", landing: "/welcome" } })).status, 204);
  // A later visit from Reddit moves the last touch, not the first.
  assert.equal((await call("/api/attribution/touch", { body: { anonId: anon, referrerHost: "www.reddit.com", landing: "/lab" } })).status, 204);
  // A later direct visit changes nothing.
  assert.equal((await call("/api/attribution/touch", { body: { anonId: anon, landing: "/" } })).status, 204);
  await signupHappened(users.maya, anon);
  assert.equal((await call("/api/events", { body: { name: "first_look_applied", anonId: anon, path: "/lab" } })).status, 204);
  assert.equal((await call("/api/events", { body: { name: "first_export", anonId: anon, path: "/lab" } })).status, 204);
  assert.equal(await paymentHappened({ userId: users.maya.id, kind: "invoice", sourceId: "in_test_1", amountCents: 3999, currency: "usd" }), "created");
  assert.equal(await paymentHappened({ userId: users.maya.id, kind: "invoice", sourceId: "in_test_1", amountCents: 3999, currency: "usd" }), "duplicate", "a retried webhook isn't counted twice");

  const first = (await report()).rows.find(r => r.channel === "tiktok")!;
  assert.deepEqual([first.visits, first.signups, first.activations, first.firstExports, first.paid, first.revenueCents], [1, 1, 1, 1, 1, 3999]);
  const last = (await report("last")).rows.find(r => r.channel === "reddit")!;
  assert.equal(last.signups, 1);
});

test("DNT / GPC: only an aggregate unknown count, no id stored", async () => {
  const before = (await report()).rows.find(r => r.channel === "unknown")?.visits ?? 0;
  assert.equal((await call("/api/attribution/touch", { body: { anonId: "dnt-browser-0001", utmSource: "youtube" }, headers: { DNT: "1" } })).status, 204);
  assert.equal((await call("/api/attribution/touch", { body: { anonId: "gpc-browser-0001", utmSource: "youtube" }, headers: { "Sec-GPC": "1" } })).status, 204);
  assert.equal((await call("/api/attribution/touch", { body: { unknown: true } })).status, 204);
  const rows = (await report()).rows;
  assert.equal(rows.find(r => r.channel === "unknown")!.visits, before + 3);
  assert.equal(rows.find(r => r.channel === "youtube"), undefined, "nothing is credited to the channel");
  const file = fs.readFileSync(path.join(TMP, "channels.json"), "utf8");
  assert.ok(!file.includes("dnt-browser-0001") && !file.includes("gpc-browser-0001"), "the ids are not stored");
  // A sign-up with no browser id counts as an unknown sign-up.
  await signupHappened(users.dnt, undefined);
  assert.equal((await report()).rows.find(r => r.channel === "unknown")!.signups, 1);
});

test("ref codes: member referral code → referral; anything else → creator:<code>", async () => {
  await call("/api/attribution/touch", { body: { anonId: "friend-browser-001", ref: "friendcode1" } });
  await call("/api/attribution/touch", { body: { anonId: "creator-browser-01", ref: "MayaShoots", utmSource: "mayashoots", utmMedium: "affiliate" } });
  const rows = (await report()).rows;
  assert.equal(rows.find(r => r.channel === "referral")!.visits, 1);
  assert.equal(rows.find(r => r.channel === "creator:mayashoots")!.visits, 1);
  // Bad input is refused.
  assert.equal((await call("/api/attribution/touch", { body: { anonId: "x" } })).status, 400);
});

test("spend and the cost-per-sign-up flag; admin only", async () => {
  assert.equal((await call("/api/admin/channels/spend", { user: "maya", body: { month: MONTH, channel: "tiktok", amount: 5 } })).status, 403);
  assert.equal((await call("/api/admin/channels/spend", { body: { month: MONTH, channel: "tiktok", amount: 5 } })).status, 401);
  assert.equal((await call(`/api/admin/channels?month=${MONTH}`, { user: "maya" })).status, 403);
  assert.equal((await call("/api/admin/channels/spend", { user: "admin", body: { month: "2026-13", channel: "tiktok", amount: 5 } })).status, 400);
  assert.equal((await call("/api/admin/channels/spend", { user: "admin", body: { month: MONTH, channel: "myspace", amount: 5 } })).status, 400);
  assert.equal((await call("/api/admin/channels/spend", { user: "admin", body: { month: MONTH, channel: "tiktok", amount: 2.5 } })).status, 200);
  let tt = (await report()).rows.find(r => r.channel === "tiktok")!;
  assert.deepEqual([tt.costPerSignup, tt.overLimit], [2.5, false]);
  assert.equal((await call("/api/admin/channels/spend", { user: "admin", body: { month: MONTH, channel: "tiktok", amount: 3 } })).status, 200);
  tt = (await report()).rows.find(r => r.channel === "tiktok")!;
  assert.deepEqual([tt.costPerSignup, tt.overLimit], [3, true]);
  // Raise the limit: no longer red.
  assert.equal((await call("/api/admin/channels/settings", { user: "admin", body: { signupCostLimit: 3.5 } })).status, 200);
  const r = await report();
  assert.equal(r.limit, 3.5);
  assert.equal(r.rows.find(x => x.channel === "tiktok")!.overLimit, false);
  const csv = await (await call(`/api/admin/channels.csv?month=${MONTH}`, { user: "admin" })).text();
  assert.match(csv, /"tiktok","1","1","1","1","1","39.99","3.00","3"/);
});

test("progress: first look / export ticks and the 14-day Plans sheet gap", async () => {
  assert.equal((await call("/api/progress")).status, 401);
  let p = await (await call("/api/progress", { user: "plain" })).json();
  assert.equal(p.plansSheetDue, true);
  assert.equal((await call("/api/progress", { user: "plain", body: { step: "look" } })).status, 200);
  assert.equal((await call("/api/progress", { user: "plain", body: { step: "nope" } })).status, 400);
  assert.equal((await call("/api/progress/plans-sheet", { user: "plain", body: {} })).status, 200);
  p = await (await call("/api/progress", { user: "plain" })).json();
  assert.ok(p.firstLookAt && !p.firstExportAt);
  assert.equal(p.plansSheetDue, false, "shown once per 14 days");
});
