/**
 * Referrals ("give a month, get a month"): rewarded only on the friend's
 * first paid plan invoice, delivered as a signed Stripe webhook. Stripe calls
 * are stubbed (no network); the balance credits they would make are captured.
 * Covers: no reward at sign-up, for packs or for a zero (trial) invoice;
 * exactly once on replays and later invoices; self-referral blocked; the
 * 12-months-a-year cap; free referrers get a month of Plus; the feature flag.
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

const TMP = fs.mkdtempSync(path.join(os.tmpdir(), "kinora-referrals-"));
process.env.NODE_ENV = "test";
process.env.DATA_DIR = TMP;
process.env.STRIPE_WEBHOOK_SECRET = "whsec_test_kinora_referrals";
process.env.ADMIN_EMAILS = "admin@example.test";
process.env.REFERRALS_ON = "true";
delete process.env.DATABASE_URL;

const { default: express } = await import("express");
const { default: Stripe } = await import("stripe");
const { registerStripeWebhook } = await import("../features/commerce/routes");
const { registerChannelRoutes } = await import("../features/channels/routes");
const { registerReferralRoutes, emailKey } = await import("../features/referrals/program");
const { referralStore } = await import("../features/referrals/store");
const { signupHappened, paymentHappened } = await import("../features/channels/hooks");
const { storage } = await import("../core/storage");

const stripe = new Stripe("sk_test_dummy_not_used", { apiVersion: "2025-09-30.clover" });
type Credit = { customer: string; amount: number; currency: string; key: string };
const credits: Credit[] = [];
const PRICES: Record<string, { unit_amount: number; interval: "month" | "year" }> = {
  sub_ref_monthly: { unit_amount: 999, interval: "month" },
  sub_friend: { unit_amount: 499, interval: "month" },
  sub_friend_yearly: { unit_amount: 3999, interval: "year" },
};
(stripe.subscriptions as any).retrieve = async (id: string) => {
  const p = PRICES[id];
  if (!p) throw new Error("no such subscription " + id);
  return { id, status: "active", items: { data: [{ price: { unit_amount: p.unit_amount, currency: "usd", recurring: { interval: p.interval, interval_count: 1 } } }] } };
};
(stripe.customers as any).createBalanceTransaction = async (customer: string, params: { amount: number; currency: string }, opts: { idempotencyKey: string }) => {
  // Stripe dedupes on the idempotency key: a repeat returns the first result without a second credit.
  if (!credits.some(c => c.key === opts.idempotencyKey)) credits.push({ customer, amount: params.amount, currency: params.currency, key: opts.idempotencyKey });
  return { id: "cbtxn_" + credits.length };
};

let server: Server;
let base = "";
before(async () => {
  const app = express();
  app.use(express.json({ verify: (req, _res, buf) => { if ((req as any).originalUrl?.startsWith("/api/stripe-webhook")) (req as any).rawBody = buf; } }));
  app.use(async (req, _res, next) => {
    const id = Number(req.get("x-test-user") ?? 0);
    const u = id ? await storage.getUser(id) : undefined;
    (req as any).user = u;
    (req as any).isAuthenticated = () => !!u;
    next();
  });
  registerStripeWebhook(app, stripe);
  registerChannelRoutes(app);
  registerReferralRoutes(app, stripe);
  server = app.listen(0);
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});
after(async () => { server?.close(); await new Promise(r => setTimeout(r, 500)); fs.rmSync(TMP, { recursive: true, force: true }); }); // after batched JSON writes land

const sign = (payload: string) => stripe.webhooks.generateTestHeaderString({ payload, secret: process.env.STRIPE_WEBHOOK_SECRET! });
let evt = 0;
function invoiceEvent(o: { id: string; customer: string; amount: number; subscription: string; reason?: string }) {
  return JSON.stringify({
    id: `evt_ref_${++evt}`, object: "event", type: "invoice.paid", api_version: "2025-09-30.clover",
    data: { object: { id: o.id, object: "invoice", customer: o.customer, amount_paid: o.amount, currency: "usd", billing_reason: o.reason ?? "subscription_create", parent: { subscription_details: { subscription: o.subscription } } } },
  });
}
const webhook = (payload: string, sig = sign(payload)) => fetch(base + "/api/stripe-webhook", { method: "POST", headers: { "content-type": "application/json", "stripe-signature": sig }, body: payload });
const touch = (anonId: string, ref: string) => fetch(base + "/api/attribution/touch", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ anonId, ref }) });
async function newUser(email: string, stripeIds?: [string, string]) {
  const u = await storage.createUser({ email, password: "x", tier: "free" } as any);
  if (stripeIds) await storage.updateUserStripeInfo(u.id, stripeIds[0], stripeIds[1]);
  return (await storage.getUser(u.id))!;
}
async function referredSignup(email: string, code: string, anonId: string, stripeIds?: [string, string]) {
  assert.equal((await touch(anonId, code)).status, 204);
  const u = await newUser(email, stripeIds);
  await signupHappened(u, anonId);
  return u;
}

let referrer: Awaited<ReturnType<typeof newUser>>;
let code = "";
let friend: Awaited<ReturnType<typeof newUser>>;

test("a member gets a code and link; a friend who signs up with it is recorded, with no reward yet", async () => {
  referrer = await newUser("maya.shoots@gmail.com", ["cus_ref", "sub_ref_monthly"]);
  await fetch(base + "/api/attribution/touch", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ anonId: "referrer-browser-01", utmSource: "tiktok" }) });
  await signupHappened(referrer, "referrer-browser-01");
  const me = await (await fetch(base + "/api/referrals/me", { headers: { "x-test-user": String(referrer.id) } })).json();
  assert.equal(me.enabled, true);
  assert.match(me.code, /^[a-z2-9]{8}$/);
  assert.match(me.link, new RegExp(`/welcome\\?ref=${me.code}$`));
  code = me.code;
  friend = await referredSignup("friend@example.test", code, "friend-browser-001", ["cus_friend", ""]);
  const r = await referralStore.forReferred(friend.id);
  assert.equal(r?.status, "signed_up");
  assert.equal(r?.referrerId, referrer.id);
  assert.equal(credits.length, 0, "nothing for a sign-up");
});

test("no reward for a pack purchase, a zero (trial) invoice, or a webhook with a bad signature", async () => {
  await paymentHappened({ userId: friend.id, kind: "one_time", sourceId: "cs_test_pack_1", amountCents: 2400, currency: "usd", product: "pack_starter" });
  const trial = invoiceEvent({ id: "in_trial_1", customer: "cus_friend", amount: 0, subscription: "sub_friend" });
  assert.equal((await webhook(trial)).status, 200);
  const paid = invoiceEvent({ id: "in_paid_1", customer: "cus_friend", amount: 499, subscription: "sub_friend" });
  assert.equal((await webhook(paid, "t=1,v1=deadbeef")).status, 400);
  assert.equal(credits.length, 0);
  assert.equal((await referralStore.forReferred(friend.id))?.status, "signed_up");
});

test("the friend's first paid invoice credits both one month, exactly once", async () => {
  const paid = invoiceEvent({ id: "in_paid_1", customer: "cus_friend", amount: 499, subscription: "sub_friend" });
  assert.equal((await webhook(paid)).status, 200);
  assert.deepEqual(credits.map(c => [c.customer, c.amount, c.key]).sort(), [
    ["cus_friend", -499, `kinora-referral-1-friend`],
    ["cus_ref", -999, `kinora-referral-1-referrer`],
  ].sort());
  const r = await referralStore.forReferred(friend.id);
  assert.equal(r?.status, "rewarded");
  assert.equal(r?.invoiceId, "in_paid_1");
  // Stripe retries the same event, and the next month's invoice arrives: nothing more.
  assert.equal((await webhook(paid)).status, 200);
  assert.equal((await webhook(invoiceEvent({ id: "in_paid_2", customer: "cus_friend", amount: 499, subscription: "sub_friend", reason: "subscription_cycle" }))).status, 200);
  assert.equal(credits.length, 2);
  const me = await (await fetch(base + "/api/referrals/me", { headers: { "x-test-user": String(referrer.id) } })).json();
  assert.deepEqual([me.joined, me.paid, me.monthsThisYear], [1, 1, 1]);
});

test("a yearly friend gets one month's worth (a twelfth of the year)", async () => {
  const f = await referredSignup("yearly@example.test", code, "yearly-browser-01", ["cus_yearly", ""]);
  assert.equal((await webhook(invoiceEvent({ id: "in_y_1", customer: "cus_yearly", amount: 3999, subscription: "sub_friend_yearly" }))).status, 200);
  assert.equal(credits.find(c => c.customer === "cus_yearly")?.amount, -333);
  assert.equal((await referralStore.forReferred(f.id))?.status, "rewarded");
});

test("self-referrals are blocked: same email (gmail dots/+tag) or same browser", async () => {
  assert.equal(emailKey("Maya.Shoots+kinora@googlemail.com"), "mayashoots@gmail.com");
  const sameEmail = await referredSignup("m.a.y.a.shoots+2@gmail.com", code, "other-browser-001", ["cus_self1", ""]);
  const sameBrowser = await referredSignup("new-person@example.test", code, "referrer-browser-01", ["cus_self2", ""]);
  assert.equal((await referralStore.forReferred(sameEmail.id))?.status, "blocked");
  // The referrer's own browser is already linked to the referrer, so it can't start a referral at all.
  assert.ok([undefined, "blocked"].includes((await referralStore.forReferred(sameBrowser.id))?.status));
  const before = credits.length;
  await webhook(invoiceEvent({ id: "in_self_1", customer: "cus_self1", amount: 499, subscription: "sub_friend" }));
  await webhook(invoiceEvent({ id: "in_self_2", customer: "cus_self2", amount: 499, subscription: "sub_friend" }));
  assert.equal(credits.length, before);
});

test("a free referrer (no paid plan) gets a month of Plus", async () => {
  const free = await newUser("free-referrer@example.test");
  const c = await referralStore.codeFor(free.id);
  const f = await referredSignup("friend-of-free@example.test", c, "fof-browser-0001", ["cus_fof", ""]);
  await webhook(invoiceEvent({ id: "in_fof_1", customer: "cus_fof", amount: 499, subscription: "sub_friend" }));
  const u = (await storage.getUser(free.id))!;
  assert.equal(u.tier, "plus");
  const days = (new Date(u.tierExpiresAt!).getTime() - Date.now()) / 86400000;
  assert.ok(days > 29 && days < 31, `expiry in ${days} days`);
  assert.match((await referralStore.forReferred(f.id))!.note!, /referrer: a month of Plus/);
});

test("cap: at most 12 months a year for the referrer (the friend still gets theirs)", async () => {
  const busy = await newUser("busy@example.test", ["cus_busy", "sub_ref_monthly"]);
  const c = await referralStore.codeFor(busy.id);
  for (let i = 0; i < 12; i++) {
    await referralStore.create({ referrerId: busy.id, referredId: 10_000 + i, code: c });
    const r = await referralStore.claimReward(10_000 + i, `in_fake_${i}`);
    await referralStore.finish(r!.id, "rewarded", "seeded");
  }
  const f = await referredSignup("thirteenth@example.test", c, "thirteen-browser", ["cus_13", ""]);
  await webhook(invoiceEvent({ id: "in_13_1", customer: "cus_13", amount: 499, subscription: "sub_friend" }));
  assert.equal((await referralStore.forReferred(f.id))?.status, "capped");
  assert.ok(credits.some(c2 => c2.customer === "cus_13"), "friend credited");
  assert.ok(!credits.some(c2 => c2.customer === "cus_busy"), "referrer not credited past the cap");
});

test("admin view: referrals, paid conversions and measured K; flag off hides it", async () => {
  const admin = await newUser("admin@example.test");
  const j = await (await fetch(base + "/api/admin/referrals", { headers: { "x-test-user": String(admin.id) } })).json();
  assert.equal(j.enabled, true);
  assert.ok(j.totals.paid >= 4 && j.totals.blocked >= 1);
  assert.ok(j.k.signups > 0 && j.k.signupK > 0);
  assert.equal((await fetch(base + "/api/admin/referrals", { headers: { "x-test-user": String(friend.id) } })).status, 403);

  process.env.REFERRALS_ON = "false";
  try {
    const me = await (await fetch(base + "/api/referrals/me", { headers: { "x-test-user": String(referrer.id) } })).json();
    assert.deepEqual(me, { enabled: false });
    const late = await referredSignup("late@example.test", code, "late-browser-001", ["cus_late", ""]);
    assert.equal(await referralStore.forReferred(late.id), null, "no referral recorded while off");
  } finally {
    process.env.REFERRALS_ON = "true";
  }
});
