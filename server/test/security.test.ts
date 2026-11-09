/**
 * Security regressions: account takeover through email capitals, mass
 * assignment at sign-up, login enumeration, hashed reset tokens, sessions
 * signed out after a password change, account deletion, body limits, the CSP
 * script hashes and the generic 500 answer.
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
import { createHash } from "node:crypto";

const TMP = fs.mkdtempSync(path.join(os.tmpdir(), "kinora-security-"));
process.env.NODE_ENV = "test";
process.env.DATA_DIR = TMP;
process.env.SESSION_SECRET = "test-only-session-secret-not-used-anywhere";
process.env.ADMIN_EMAILS = "boss@example.test";
delete process.env.DATABASE_URL;
delete process.env.STRIPE_SECRET_KEY;
delete process.env.RESEND_API_KEY;

const { default: express } = await import("express");
const { registerRoutes } = await import("../api/routes");
const { installBodyParsers, errorHandler, inlineScriptHashes, cspDirectives } = await import("../middleware/security");
const { storage } = await import("../core/storage");
const { hashResetToken, normalizeEmail, pickRegistration, LOGIN_FAILED } = await import("../core/authUtils");
const { purchaseStore } = await import("../features/commerce/store");

let server: Server;
let base = "";
let ipSeq = 1;

before(async () => {
  const app = express();
  installBodyParsers(app);
  const httpServer = await registerRoutes(app);
  app.get("/boom", () => { throw new Error("db password is hunter2"); });
  app.use(errorHandler);
  server = httpServer.listen(0);
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});
after(() => { server?.close(); fs.rmSync(TMP, { recursive: true, force: true }); });

/** A tiny client with its own cookie, from its own IP (the auth limiter is per IP). */
function client() {
  let cookie = "";
  const ip = `10.0.0.${ipSeq++}`;
  return async (method: string, p: string, body?: unknown, raw?: string) => {
    const r = await fetch(base + p, {
      method,
      headers: { "Content-Type": "application/json", "X-Forwarded-For": ip, ...(cookie ? { Cookie: cookie } : {}) },
      body: raw ?? (body === undefined ? undefined : JSON.stringify(body)),
    });
    const set = r.headers.get("set-cookie");
    if (set) cookie = set.split(";")[0];
    let json: any = null;
    try { json = await r.json(); } catch { /* empty */ }
    return { status: r.status, body: json };
  };
}
const PW = "Kinora!Test2026";
const PW2 = "Kinora!Other2026";

test("helpers: emails are normalised; sign-up keeps only email, password, username", () => {
  assert.equal(normalizeEmail("  Boss@Example.TEST "), "boss@example.test");
  assert.equal(normalizeEmail(42), null);
  const r = pickRegistration({ email: "A@B.co", password: "x", tier: "pro", stripeCustomerId: "cus_x", tierExpiresAt: "2099-01-01", id: 1 });
  assert.ok(r.ok);
  assert.deepEqual(r.ok && r.value, { email: "a@b.co", password: "x" });
});

test("an admin email can't be claimed again with different capitals", async () => {
  const admin = client(), attacker = client();
  assert.equal((await admin("POST", "/api/register", { email: "boss@example.test", password: PW })).status, 201);
  const r = await attacker("POST", "/api/register", { email: "Boss@Example.TEST", password: PW });
  assert.equal(r.status, 400);
  // The attacker isn't signed in as anyone, so the admin view stays closed.
  assert.equal((await attacker("GET", "/api/admin/growth")).status, 401);
  // The real admin can log in with any capitals and is an admin.
  const again = client();
  const login = await again("POST", "/api/login", { email: "BOSS@example.test", password: PW });
  assert.equal(login.status, 200);
  assert.equal(login.body.isAdmin, true);
});

test("sign-up ignores tier, Stripe ids and expiry in the body", async () => {
  const c = client();
  const r = await c("POST", "/api/register", { email: "Mass@Example.test", password: PW, tier: "pro", stripeCustomerId: "cus_victim", stripeSubscriptionId: "sub_victim", tierExpiresAt: "2099-01-01T00:00:00Z", totalConversions: -5 });
  assert.equal(r.status, 201);
  assert.equal(r.body.email, "mass@example.test");
  assert.equal(r.body.tier, "free");
  assert.equal(r.body.stripeCustomerId, null);
  assert.equal(r.body.stripeSubscriptionId, null);
  assert.equal(r.body.tierExpiresAt, null);
  assert.equal(r.body.totalConversions, 0);
  // So the billing portal has no customer to open.
  assert.notEqual((await c("POST", "/api/billing/portal", {})).status, 200);
});

test("login gives one answer for an unknown email and a wrong password", async () => {
  const c = client();
  await c("POST", "/api/register", { email: "enum@example.test", password: PW });
  const unknown = await client()("POST", "/api/login", { email: "nobody@example.test", password: PW });
  const wrong = await client()("POST", "/api/login", { email: "enum@example.test", password: "Wrong!Pass2026" });
  assert.equal(unknown.status, 401);
  assert.equal(wrong.status, 401);
  assert.equal(unknown.body.error, LOGIN_FAILED);
  assert.deepEqual(unknown.body, wrong.body);
});

test("reset tokens are looked up by hash, and a reset signs out old sessions", async () => {
  const laptop = client();
  const reg = await laptop("POST", "/api/register", { email: "reset@example.test", password: PW });
  const userId = reg.body.id;
  assert.equal((await laptop("GET", "/api/user")).status, 200);

  // A token stored in plain text (as before) no longer works.
  await storage.createPasswordResetToken({ userId, token: "plain-token-123", expiresAt: new Date(Date.now() + 60_000), used: false });
  assert.equal((await client()("POST", "/api/auth/reset-password", { token: "plain-token-123", newPassword: PW2 })).status, 400);

  // The stored hash of the emailed token does.
  const token = "emailed-token-" + Date.now();
  await storage.createPasswordResetToken({ userId, token: hashResetToken(token), expiresAt: new Date(Date.now() + 60_000), used: false });
  assert.equal((await client()("POST", "/api/auth/reset-password", { token, newPassword: PW2 })).status, 200);
  // Used once only.
  assert.equal((await client()("POST", "/api/auth/reset-password", { token, newPassword: PW })).status, 400);

  // The laptop's session was made with the old password: signed out.
  assert.equal((await laptop("GET", "/api/user")).status, 401);
  assert.equal((await client()("POST", "/api/login", { email: "reset@example.test", password: PW })).status, 401);
  assert.equal((await client()("POST", "/api/login", { email: "reset@example.test", password: PW2 })).status, 200);
});

test("changing the password keeps this device signed in and signs out the others", async () => {
  const phone = client(), laptop = client();
  await phone("POST", "/api/register", { email: "change@example.test", password: PW });
  await laptop("POST", "/api/login", { email: "change@example.test", password: PW });
  const r = await phone("PATCH", "/api/user/password", { currentPassword: PW, newPassword: PW2 });
  assert.equal(r.status, 200);
  assert.equal((await phone("GET", "/api/user")).status, 200);
  assert.equal((await laptop("GET", "/api/user")).status, 401);
});

test("account deletion needs the password and DELETE, then removes the account", async () => {
  const c = client();
  const reg = await c("POST", "/api/register", { email: "leaver@example.test", password: PW });
  const userId = reg.body.id;
  await purchaseStore.record({ userId, product: "pack_starter", stripeSessionId: "test_delete_" + Date.now(), amountTotal: 2400, currency: "usd", email: "leaver@example.test" });
  assert.equal((await c("POST", "/api/account/delete", { password: PW })).status, 400);
  assert.equal((await c("POST", "/api/account/delete", { password: "nope", confirm: "DELETE" })).status, 401);
  const del = await c("POST", "/api/account/delete", { password: PW, confirm: "DELETE" });
  assert.equal(del.status, 200);
  assert.equal(del.body.deleted, true);
  assert.equal((await c("GET", "/api/user")).status, 401);
  assert.equal((await client()("POST", "/api/login", { email: "leaver@example.test", password: PW })).status, 401);
  assert.equal(await storage.getUser(userId), undefined);
  // The order is kept for accounting but no longer points at anyone.
  assert.equal((await purchaseStore.forUser(userId)).length, 0);
  const kept = (await purchaseStore.all()).find(p => p.userId === -userId);
  assert.ok(kept);
  assert.equal(kept!.email, null);
  // Signed out: the route refuses.
  assert.equal((await c("POST", "/api/account/delete", { password: PW, confirm: "DELETE" })).status, 401);
});

test("JSON bodies are capped at 1 MB except photo routes; errors don't leak internals", async () => {
  const c = client();
  const big = JSON.stringify({ email: "x".repeat(2_000_000) + "@example.test", device: "iphone" });
  const r = await c("POST", "/api/waitlist", undefined, big);
  assert.equal(r.status, 413);
  assert.doesNotMatch(JSON.stringify(r.body), /stack|node_modules|limit:/i);
  // A 2 MB photo body is still accepted by the analyse route (it fails later on the fake image, not on size).
  const photo = await c("POST", "/api/analyze", undefined, JSON.stringify({ imageData: "data:image/png;base64," + "A".repeat(2_000_000) }));
  assert.notEqual(photo.status, 413);
  const boom = await c("GET", "/boom");
  assert.equal(boom.status, 500);
  assert.doesNotMatch(JSON.stringify(boom.body), /hunter2/);
});

test("CSP allows the built page's inline scripts by hash and nothing else inline", () => {
  const html = `<html><head><script type="module" src="/assets/a.js"></script><script>var a=1;</script><script type="application/ld+json">{"x":1}</script></head></html>`;
  const hashes = inlineScriptHashes(html);
  assert.equal(hashes.length, 2);
  assert.ok(hashes.includes("'sha256-" + createHash("sha256").update("var a=1;").digest("base64") + "'"));
  const d = cspDirectives(hashes);
  assert.ok(!d.scriptSrc.includes("'unsafe-inline'"));
  assert.deepEqual(d.objectSrc, ["'none'"]);
  assert.deepEqual(d.frameAncestors, ["'self'"]);
});
