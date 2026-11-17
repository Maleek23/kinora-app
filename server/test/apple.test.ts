/**
 * App Store subscriptions: every purchase is confirmed with Apple, lands only on
 * the account it was bought for, and renewals, expiry and refunds move the plan.
 *
 *   npm run test:server
 */
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { generateKeyPairSync, verify } from "node:crypto";
import type { AddressInfo } from "node:net";
import type { Server } from "node:http";

const TMP = fs.mkdtempSync(path.join(os.tmpdir(), "kinora-apple-"));
const { privateKey, publicKey } = generateKeyPairSync("ec", { namedCurve: "P-256" });
process.env.NODE_ENV = "test";
process.env.DATA_DIR = TMP;
process.env.SESSION_SECRET = "test-only-session-secret-apple";
process.env.APPLE_IAP_KEY_ID = "TESTKEY123";
process.env.APPLE_IAP_ISSUER_ID = "00000000-0000-0000-0000-000000000000";
process.env.APPLE_IAP_KEY_P8 = privateKey.export({ type: "pkcs8", format: "pem" }).toString();
delete process.env.DATABASE_URL; delete process.env.STRIPE_SECRET_KEY; delete process.env.RESEND_API_KEY; delete process.env.ADMIN_EMAILS;

const { default: express } = await import("express");
const { registerRoutes } = await import("../api/routes");
const { installBodyParsers, errorHandler } = await import("../middleware/security");
const { apiToken, appAccountToken, setAppleFetcher } = await import("../features/commerce/apple");

const b64 = (o: unknown) => Buffer.from(JSON.stringify(o)).toString("base64url");
const jws = (o: unknown) => `${b64({ alg: "ES256" })}.${b64(o)}.sig`;
/** What "Apple" knows: transaction id -> transaction. Unknown ids are 404 in both environments. */
const apple = new Map<string, Record<string, unknown>>();
let lastAuth = "";

let server: Server; let base = ""; let ipSeq = 1;
before(async () => {
  setAppleFetcher(async (url, init) => {
    lastAuth = String((init.headers as Record<string, string>).Authorization ?? "");
    const id = url.split("/").pop()!;
    const t = apple.get(id);
    if (!t || (url.includes("sandbox") !== (t.environment === "Sandbox"))) return new Response("{}", { status: 404 });
    return new Response(JSON.stringify({ signedTransactionInfo: jws(t) }), { status: 200 });
  });
  const app = express(); installBodyParsers(app);
  const s = await registerRoutes(app); app.use(errorHandler);
  server = s.listen(0); base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});
after(() => { server?.close(); fs.rmSync(TMP, { recursive: true, force: true }); });

function client() {
  let cookie = ""; const ip = `10.7.0.${ipSeq++}`;
  return async (method: string, p: string, body?: unknown) => {
    const r = await fetch(base + p, { method, headers: { "Content-Type": "application/json", "X-Forwarded-For": ip, ...(cookie ? { Cookie: cookie } : {}) }, body: body === undefined ? undefined : JSON.stringify(body) });
    const set = r.headers.get("set-cookie"); if (set) cookie = set.split(";")[0];
    let json: any = null; try { json = await r.json(); } catch { /* empty */ }
    return { status: r.status, body: json };
  };
}
const PW = "Kinora!Apple2026";
const DAY = 86400000;

test("the App Store API token is a valid ES256 JWT for this app", () => {
  const t = apiToken(1_800_000_000);
  const [h, p, s] = t.split(".");
  const head = JSON.parse(Buffer.from(h, "base64url").toString()), body = JSON.parse(Buffer.from(p, "base64url").toString());
  assert.equal(head.alg, "ES256"); assert.equal(head.kid, "TESTKEY123");
  assert.equal(body.aud, "appstoreconnect-v1"); assert.equal(body.bid, "app.kinora.camera"); assert.ok(body.exp - body.iat <= 3600);
  assert.ok(verify("sha256", Buffer.from(`${h}.${p}`), { key: publicKey, dsaEncoding: "ieee-p1363" }, Buffer.from(s, "base64url")));
});

test("the account token is a stable UUID per account", () => {
  assert.match(appAccountToken(7), /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
  assert.equal(appAccountToken(7), appAccountToken(7)); assert.notEqual(appAccountToken(7), appAccountToken(8));
});

test("a purchase is confirmed with Apple and sets the plan; nobody else can claim it", async () => {
  const me = client(), other = client();
  await me("POST", "/api/register", { email: "buyer@example.test", password: PW });
  await other("POST", "/api/register", { email: "other@example.test", password: PW });
  const { body: acct } = await me("GET", "/api/iap/apple/account");
  assert.equal(acct.configured, true);

  const exp = Date.now() + 365 * DAY;
  apple.set("1001", { transactionId: "1001", originalTransactionId: "1000", bundleId: "app.kinora.camera", productId: "app.kinora.plus.yearly", expiresDate: exp, appAccountToken: acct.accountToken, environment: "Sandbox" });
  const r = await me("POST", "/api/iap/apple/verify", { transactionId: "1001" });
  assert.equal(r.status, 200, JSON.stringify(r.body)); assert.equal(r.body.tier, "plus");
  assert.ok(lastAuth.startsWith("Bearer ey"));
  assert.equal((await me("GET", "/api/user")).body.tier, "plus");

  // The other account restoring the same Apple subscription is refused
  const steal = await other("POST", "/api/iap/apple/verify", { transactionId: "1001" });
  assert.equal(steal.status, 409);
  assert.equal((await other("GET", "/api/user")).body.tier, "free");

  // A made-up id, another app's purchase, or a non-Kinora product never sets a plan
  assert.equal((await me("POST", "/api/iap/apple/verify", { transactionId: "999999" })).status, 502);
  apple.set("2001", { transactionId: "2001", originalTransactionId: "2000", bundleId: "com.other.app", productId: "app.kinora.pro.yearly", expiresDate: exp, appAccountToken: acct.accountToken, environment: "Production" });
  assert.equal((await me("POST", "/api/iap/apple/verify", { transactionId: "2001" })).status, 400);
});

test("renewal, refund and expiry arrive as App Store notifications and move the plan", async () => {
  const me = client();
  await me("POST", "/api/register", { email: "renew@example.test", password: PW });
  const { body: acct } = await me("GET", "/api/iap/apple/account");
  apple.set("3001", { transactionId: "3001", originalTransactionId: "3000", bundleId: "app.kinora.camera", productId: "app.kinora.pro.monthly", expiresDate: Date.now() + 30 * DAY, appAccountToken: acct.accountToken, environment: "Production" });
  assert.equal((await me("POST", "/api/iap/apple/verify", { transactionId: "3001" })).body.tier, "pro");

  // Refund: Apple marks the transaction revoked. The notification only carries the id; the server asks Apple.
  apple.set("3002", { transactionId: "3002", originalTransactionId: "3000", bundleId: "app.kinora.camera", productId: "app.kinora.pro.monthly", expiresDate: Date.now() + 30 * DAY, revocationDate: Date.now(), appAccountToken: acct.accountToken, environment: "Production" });
  const note = await fetch(base + "/api/iap/apple/notifications", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ signedPayload: jws({ notificationType: "REFUND", data: { signedTransactionInfo: jws({ transactionId: "3002", productId: "app.kinora.pro.yearly" }) } }) }) });
  assert.equal(note.status, 200);
  assert.equal((await me("GET", "/api/user")).body.tier, "free");

  // A forged notification can't grant anything: Apple doesn't know the id
  const forged = await fetch(base + "/api/iap/apple/notifications", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ signedPayload: jws({ notificationType: "DID_RENEW", data: { signedTransactionInfo: jws({ transactionId: "424242" }) } }) }) });
  assert.equal(forged.status, 500);
  assert.equal((await me("GET", "/api/user")).body.tier, "free");

  // Expired long ago (past the grace days): reads as Free
  apple.set("3003", { transactionId: "3003", originalTransactionId: "3000", bundleId: "app.kinora.camera", productId: "app.kinora.pro.monthly", expiresDate: Date.now() - 10 * DAY, appAccountToken: acct.accountToken, environment: "Production" });
  assert.equal((await me("POST", "/api/iap/apple/verify", { transactionId: "3003" })).body.tier, "free");
});
