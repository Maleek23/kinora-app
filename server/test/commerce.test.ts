/**
 * Server tests for one-time purchases, entitlements, downloads and beta
 * onboarding. No network: Stripe is constructed with a dummy key and webhook
 * payloads are signed locally with a test secret. Storage is the JSON-file
 * fallback in a temp folder.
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

const TMP = fs.mkdtempSync(path.join(os.tmpdir(), "kinora-commerce-"));
process.env.NODE_ENV = "test";
process.env.DATA_DIR = TMP;
process.env.PACKS_DIR = path.join(TMP, "packs");
process.env.STRIPE_WEBHOOK_SECRET = "whsec_test_kinora_unit";
process.env.ADMIN_EMAILS = "admin@example.test";
delete process.env.DATABASE_URL;
for (const v of ["STRIPE_PRICE_PACK_STARTER", "STRIPE_PRICE_PACK_CINEPRINT", "STRIPE_PRICE_PACK_CINE", "STRIPE_PRICE_LIFETIME", "STRIPE_PRICE_PRO_LIFETIME", "LIFETIME_OPEN"]) delete process.env[v];

// Imported after the environment is set: the stores read DATA_DIR when they load.
const { default: express } = await import("express");
const { default: Stripe } = await import("stripe");
const { registerCommerceRoutes, registerStripeWebhook } = await import("../features/commerce/routes");
const { registerBetaRoutes } = await import("../features/beta/routes");
const { purchaseStore, forgetLifetime } = await import("../features/commerce/store");
const { growthStore } = await import("../features/growth/store");
const { withEntitlements } = await import("../core/entitlements");
const { requireTier } = await import("../middleware/tierGuard");
const tiers = await import("@shared/tiers");

const stripe = new Stripe("sk_test_dummy_not_used", { apiVersion: "2025-09-30.clover" });

type U = { id: number; email: string; tier: string; tierExpiresAt: Date | null };
const users: Record<string, U> = {
  owner: { id: 101, email: "owner@example.test", tier: "free", tierExpiresAt: null },
  other: { id: 102, email: "other@example.test", tier: "free", tierExpiresAt: null },
  pro: { id: 103, email: "pro@example.test", tier: "pro", tierExpiresAt: null },
  life: { id: 104, email: "life@example.test", tier: "free", tierExpiresAt: new Date("2020-01-01") },
  admin: { id: 105, email: "admin@example.test", tier: "free", tierExpiresAt: null },
  beta1: { id: 106, email: "b1@example.test", tier: "free", tierExpiresAt: null },
  beta2: { id: 107, email: "b2@example.test", tier: "free", tierExpiresAt: null },
};

let server: Server;
let base = "";

before(async () => {
  // A small stand-in for a built pack zip.
  fs.mkdirSync(process.env.PACKS_DIR!, { recursive: true });
  fs.writeFileSync(path.join(process.env.PACKS_DIR!, "Kinora-Resolve-Pack.zip"), Buffer.from("PK\u0003\u0004 test zip body"));

  const app = express();
  app.use(express.json({
    limit: "5mb",
    verify: (req, _res, buf) => { if ((req as any).originalUrl?.startsWith("/api/stripe-webhook")) (req as any).rawBody = buf; },
  }));
  // Test auth: X-Test-User names a user; entitlements are applied as in production.
  app.use(async (req, _res, next) => {
    const u = users[String(req.get("x-test-user") ?? "")];
    (req as any).user = u ? await withEntitlements({ ...u, password: "", username: null } as any) : undefined;
    (req as any).isAuthenticated = () => !!u;
    next();
  });
  registerStripeWebhook(app, stripe);
  registerCommerceRoutes(app, stripe);
  registerBetaRoutes(app);
  app.get("/pro-only", requireTier("pro"), (_req, res) => res.json({ ok: true }));
  server = app.listen(0);
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

after(() => {
  server?.close();
  fs.rmSync(TMP, { recursive: true, force: true });
});

const call = (p: string, opts: { user?: string; method?: string; body?: unknown; headers?: Record<string, string>; raw?: string } = {}) =>
  fetch(base + p, {
    method: opts.method ?? (opts.body !== undefined || opts.raw !== undefined ? "POST" : "GET"),
    headers: { "content-type": "application/json", ...(opts.user ? { "x-test-user": opts.user } : {}), ...(opts.headers ?? {}) },
    body: opts.raw ?? (opts.body !== undefined ? JSON.stringify(opts.body) : undefined),
  });

function checkoutEvent(sessionId: string, product: string, userId: number) {
  return JSON.stringify({
    id: "evt_test_" + sessionId, object: "event", type: "checkout.session.completed", api_version: "2025-09-30.clover",
    data: { object: {
      id: sessionId, object: "checkout.session", mode: "payment", payment_status: "paid", status: "complete",
      amount_total: 4900, currency: "usd", payment_intent: "pi_test_123", customer_details: { email: "owner@example.test" },
      metadata: { userId: String(userId), product },
    } },
  });
}
const sign = (payload: string) => stripe.webhooks.generateTestHeaderString({ payload, secret: process.env.STRIPE_WEBHOOK_SECRET! });

// ---------------------------------------------------------------- webhook

test("webhook: a signed checkout.session.completed (payment) records the purchase once", async () => {
  const payload = checkoutEvent("cs_test_pack_starter_1", "pack_starter", users.owner.id);
  for (let i = 0; i < 2; i++) {
    const r = await call("/api/stripe-webhook", { raw: payload, headers: { "stripe-signature": sign(payload) } });
    assert.equal(r.status, 200, await r.text());
  }
  const rows = (await purchaseStore.forUser(users.owner.id)).filter(p => p.stripeSessionId === "cs_test_pack_starter_1");
  assert.equal(rows.length, 1, "replayed webhook must not duplicate");
  assert.equal(rows[0].product, "pack_starter");
  assert.equal(rows[0].amountTotal, 4900);
  assert.equal(rows[0].currency, "usd");
  assert.equal(rows[0].stripePaymentIntentId, "pi_test_123");
  assert.ok(rows[0].createdAt instanceof Date);
});

test("webhook: a bad or missing signature is refused and nothing is recorded", async () => {
  const payload = checkoutEvent("cs_test_forged", "pro_lifetime", users.other.id);
  const bad = await call("/api/stripe-webhook", { raw: payload, headers: { "stripe-signature": "t=1,v1=deadbeef" } });
  assert.equal(bad.status, 400);
  const none = await call("/api/stripe-webhook", { raw: payload });
  assert.equal(none.status, 400);
  // A body changed after signing fails too.
  const sig = sign(payload);
  const tampered = await call("/api/stripe-webhook", { raw: payload.replace("102", "999"), headers: { "stripe-signature": sig } });
  assert.equal(tampered.status, 400);
  assert.equal((await purchaseStore.forUser(users.other.id)).length, 0);
});

test("webhook: unpaid or product-less sessions are ignored", async () => {
  const unpaid = JSON.parse(checkoutEvent("cs_test_unpaid", "pack_cineprint", users.other.id));
  unpaid.data.object.payment_status = "unpaid";
  const p1 = JSON.stringify(unpaid);
  assert.equal((await call("/api/stripe-webhook", { raw: p1, headers: { "stripe-signature": sign(p1) } })).status, 200);
  const p2 = checkoutEvent("cs_test_noproduct", "not_a_product", users.other.id);
  assert.equal((await call("/api/stripe-webhook", { raw: p2, headers: { "stripe-signature": sign(p2) } })).status, 200);
  assert.equal((await purchaseStore.forUser(users.other.id)).length, 0);
});

// ---------------------------------------------------------------- entitlements

test("entitlements: lifetime reads as Pro, never expires; other tiers unchanged", async () => {
  assert.equal(tiers.effectiveTier("free", { lifetimePro: true }), "pro");
  assert.equal(tiers.effectiveTier("plus", {}), "plus");
  assert.equal(tiers.effectiveTier("creator", {}), "plus");
  assert.equal(tiers.effectiveTier("studio", {}), "pro");
  assert.equal(tiers.effectiveTier(null, {}), "free");
  assert.equal(tiers.tierExpired(new Date("2020-01-01"), {}), true);
  assert.equal(tiers.tierExpired(new Date("2020-01-01"), { lifetimePro: true }), false);
  assert.equal(tiers.tierExpired(null, {}), false);

  const before = await withEntitlements({ ...users.life, password: "", username: null } as any);
  assert.equal(before.tier, "free");
  assert.equal(before.lifetimePro, false);
  const payload = checkoutEvent("cs_test_lifetime_life", "pro_lifetime", users.life.id);
  assert.equal((await call("/api/stripe-webhook", { raw: payload, headers: { "stripe-signature": sign(payload) } })).status, 200);
  const after = await withEntitlements({ ...users.life, password: "", username: null } as any);
  assert.equal(after.tier, "pro");
  assert.equal(after.lifetimePro, true);
  assert.equal(after.tierExpiresAt, null);
  // requireTier("pro") passes for lifetime even though the stored tier is an expired "free".
  assert.equal((await call("/pro-only", { user: "life" })).status, 200);
  assert.equal((await call("/pro-only", { user: "other" })).status, 403);
  assert.equal((await call("/pro-only", { user: "pro" })).status, 200);
});

test("entitlements: pack downloads for owners and Pro only", () => {
  assert.equal(tiers.canDownloadPack("free", ["pack_starter"], "pack_starter"), true);
  assert.equal(tiers.canDownloadPack("free", ["pack_starter"], "pack_cineprint"), false);
  assert.equal(tiers.canDownloadPack("plus", [], "pack_starter"), false);
  assert.equal(tiers.canDownloadPack("pro", [], "pack_cineprint"), true);
  assert.equal(tiers.canDownloadPack("pro", [], "pro_lifetime"), false, "lifetime isn't a download");
});

// ---------------------------------------------------------------- checkout

test("checkout: missing price IDs fail gracefully, no payment taken", async () => {
  for (const product of ["pack_starter", "pack_cineprint"]) {
    const r = await call("/api/checkout/one-time", { user: "other", body: { product } });
    assert.equal(r.status, 503);
    const j = await r.json();
    assert.equal(j.code, "price_not_configured");
    assert.match(j.error, /isn't set up yet\. No payment was taken/);
  }
  assert.equal((await call("/api/checkout/one-time", { body: { product: "pack_starter" } })).status, 401);
  assert.equal((await call("/api/checkout/one-time", { user: "other", body: { product: "nope" } })).status, 400);
  // Already owned: no second checkout.
  const owned = await call("/api/checkout/one-time", { user: "owner", body: { product: "pack_starter" } });
  assert.equal(owned.status, 409);
});

test("lifetime: the 250 cap and LIFETIME_OPEN=false block new checkouts", async () => {
  assert.deepEqual(tiers.lifetimeStatus(0, true), { state: "open", left: 250, sold: 0, cap: 250 });
  assert.equal(tiers.lifetimeStatus(249, true).state, "open");
  assert.equal(tiers.lifetimeStatus(250, true).state, "sold_out");
  assert.equal(tiers.lifetimeStatus(251, true).left, 0);
  assert.equal(tiers.lifetimeStatus(10, false).state, "closed");

  // Open with seats left: falls through to the price check.
  let r = await call("/api/checkout/one-time", { user: "other", body: { product: "pro_lifetime" } });
  assert.equal(r.status, 503);
  // Already a lifetime holder.
  r = await call("/api/checkout/one-time", { user: "life", body: { product: "pro_lifetime" } });
  assert.equal(r.status, 409);

  // Fill the remaining seats.
  const sold = await purchaseStore.countLifetime();
  for (let i = sold; i < tiers.LIFETIME_CAP; i++) {
    await purchaseStore.record({ userId: 10000 + i, product: "pro_lifetime", stripeSessionId: `cs_test_fill_${i}` });
  }
  assert.equal(await purchaseStore.countLifetime(), 250);
  const shop = await (await call("/api/shop")).json();
  assert.equal(shop.lifetime.state, "sold_out");
  assert.equal(shop.lifetime.left, 0);
  r = await call("/api/checkout/one-time", { user: "other", body: { product: "pro_lifetime" } });
  assert.equal(r.status, 409);
  assert.equal((await r.json()).code, "sold_out");

  process.env.LIFETIME_OPEN = "false";
  r = await call("/api/checkout/one-time", { user: "other", body: { product: "pro_lifetime" } });
  assert.equal(r.status, 410);
  assert.equal((await r.json()).code, "lifetime_closed");
  assert.equal((await (await call("/api/shop")).json()).lifetime.state, "closed");
  delete process.env.LIFETIME_OPEN;
});

// ---------------------------------------------------------------- downloads

test("downloads: owner gets 200 and the zip, others 403, signed out 401", async () => {
  const own = await call("/api/downloads/pack_starter/resolve", { user: "owner" });
  assert.equal(own.status, 200);
  assert.equal(own.headers.get("content-type"), "application/zip");
  assert.match(own.headers.get("content-disposition") ?? "", /Kinora-Resolve-Pack\.zip/);
  assert.ok((await own.arrayBuffer()).byteLength > 4);

  assert.equal((await call("/api/downloads/pack_starter/resolve", { user: "other" })).status, 403);
  assert.equal((await call("/api/downloads/pack_starter/resolve")).status, 401);
  // Pro includes both packs; lifetime is Pro.
  assert.equal((await call("/api/downloads/pack_starter/resolve", { user: "pro" })).status, 200);
  forgetLifetime(users.life.id);
  assert.equal((await call("/api/downloads/pack_starter/resolve", { user: "life" })).status, 200);
  // Unknown pack or file: 404. Owned but not built (tests can't build): 503, not a broken file.
  assert.equal((await call("/api/downloads/pack_starter/nope", { user: "owner" })).status, 404);
  assert.equal((await call("/api/downloads/pro_lifetime/resolve", { user: "owner" })).status, 404);
  assert.equal((await call("/api/downloads/pack_cineprint/rec709", { user: "pro" })).status, 503);
  assert.equal((await call("/api/downloads/pack_cineprint/rec709", { user: "owner" })).status, 403);

  const list = await (await call("/api/downloads", { user: "owner" })).json();
  assert.deepEqual(list.items.map((i: any) => i.product), ["pack_starter"]);
  assert.equal(list.items[0].files.find((f: any) => f.id === "resolve").ready, true);
  const none = await (await call("/api/downloads", { user: "other" })).json();
  assert.equal(none.items.length, 0);
});

test("test-only purchase route exists only under NODE_ENV=test", async () => {
  const r = await call("/api/test/purchase", { user: "beta2", body: { product: "pack_cineprint" } });
  assert.equal(r.status, 200);
  assert.equal((await call("/api/downloads/pack_cineprint/rec709", { user: "beta2" })).status, 503); // owned, not built here
});

// ---------------------------------------------------------------- beta

test("beta: invite is single use, expires, and invalid codes are handled", async () => {
  await growthStore.addWaitlist({ email: "b1@example.test", device: "iphone", handle: "@b1" });
  await growthStore.addWaitlist({ email: "late@example.test", device: "dji" });
  // Only admins can invite.
  assert.equal((await call("/api/admin/invites", { user: "other", body: { email: "b1@example.test" } })).status, 403);
  const inv = await call("/api/admin/invites", { user: "admin", body: { email: "b1@example.test" } });
  assert.equal(inv.status, 201);
  const { link, emailed, reason } = await inv.json();
  assert.equal(emailed, false, "never sends real email in tests");
  assert.match(reason, /tests/);
  const code = new URL(link).searchParams.get("code")!;

  assert.equal((await (await call(`/api/beta/invite/${code}`)).json()).state, "ok");
  assert.equal((await (await call(`/api/beta/invite/not-a-real-code-123`)).json()).state, "invalid");
  assert.equal((await call("/api/beta/redeem", { body: { code } })).status, 401);
  const ok = await call("/api/beta/redeem", { user: "beta1", body: { code } });
  assert.equal(ok.status, 200);
  assert.equal((await ok.json()).state, "joined");
  const me = await (await call("/api/beta/me", { user: "beta1" })).json();
  assert.equal(me.beta, true);
  // Single use.
  const again = await call("/api/beta/redeem", { user: "beta2", body: { code } });
  assert.equal(again.status, 410);
  assert.equal((await again.json()).state, "used");

  // Expired.
  await growthStore.setInvite("late@example.test", "expiredcode123", new Date(Date.now() - 1000));
  const exp = await call("/api/beta/redeem", { user: "beta2", body: { code: "expiredcode123" } });
  assert.equal(exp.status, 410);
  assert.equal((await exp.json()).state, "expired");
  assert.equal((await call("/api/beta/redeem", { user: "beta2", body: { code: "unknowncode123" } })).status, 404);

  // Checklist ticks are per user and only for members.
  const t = await (await call("/api/beta/steps", { user: "beta1", body: { step: "print_lab" } })).json();
  assert.deepEqual(t.steps, ["print_lab"]);
  assert.equal((await (await call("/api/beta/steps", { user: "other", body: { step: "print_lab" } })).json()).beta, false);
  assert.equal((await call("/api/beta/steps", { user: "beta1", body: { step: "nope" } })).status, 400);

  // Admin list and CSV.
  const admin = await (await call("/api/admin/beta", { user: "admin" })).json();
  assert.equal(admin.waitlist.find((w: any) => w.email === "b1@example.test").status, "used");
  const csv = await (await call("/api/admin/invites.csv", { user: "admin" })).text();
  assert.match(csv, /b1@example\.test/);
});

test("feedback: stored with screenshot, ticks the step, admin sees it", async () => {
  assert.equal((await call("/api/feedback", { body: { message: "hello" } })).status, 401);
  assert.equal((await call("/api/feedback", { user: "beta1", body: { message: "x" } })).status, 400);
  const png = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==";
  const r = await call("/api/feedback", { user: "beta1", body: { message: "The skin on K-1 looks too warm at night.", page: "/lab", screenshot: png } });
  assert.equal(r.status, 201);
  const me = await (await call("/api/beta/me", { user: "beta1" })).json();
  assert.ok(me.steps.includes("feedback"));
  const list = await (await call("/api/admin/feedback", { user: "admin" })).json();
  assert.equal(list.feedback[0].hasScreenshot, true);
  assert.equal(list.feedback[0].screenshot, undefined);
  const shot = await call(`/api/admin/feedback/${list.feedback[0].id}/screenshot`, { user: "admin" });
  assert.equal(shot.status, 200);
  assert.equal(shot.headers.get("content-type"), "image/png");
  const csv = await (await call("/api/admin/feedback.csv", { user: "admin" })).text();
  assert.match(csv, /too warm at night/);
  assert.equal((await call("/api/admin/feedback.csv", { user: "beta1" })).status, 403);
});
