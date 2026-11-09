/**
 * R2 pack downloads: the SigV4 signer against AWS's published worked examples,
 * and the download route (ownership checked on the server, then a short-lived
 * presigned redirect). No network.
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

const TMP = fs.mkdtempSync(path.join(os.tmpdir(), "kinora-r2-"));
process.env.NODE_ENV = "test";
process.env.DATA_DIR = TMP;
process.env.PACKS_DIR = path.join(TMP, "packs");
delete process.env.DATABASE_URL;
Object.assign(process.env, {
  R2_ACCOUNT_ID: "0123456789abcdef0123456789abcdef",
  R2_ACCESS_KEY_ID: "AKIDR2TEST",
  R2_SECRET_ACCESS_KEY: "r2-secret-test",
  R2_BUCKET: "kinora-packs",
  R2_PUBLIC: "false",
});

const { presignUrl, signRequest } = await import("../utils/sigv4");
const { presignPackDownload, r2Config, r2Ttl } = await import("../features/commerce/r2");
const { default: express } = await import("express");
const { default: Stripe } = await import("stripe");
const { registerCommerceRoutes } = await import("../features/commerce/routes");
const { purchaseStore } = await import("../features/commerce/store");
const { withEntitlements } = await import("../core/entitlements");

// AWS's example credentials from the S3 SigV4 documentation.
const AWS = { accessKeyId: "AKIAIOSFODNN7EXAMPLE", secretAccessKey: "wJalrXUtnFEMI/K7MDENG/bPxRfiCYEXAMPLEKEY", region: "us-east-1" };
const WHEN = new Date("2013-05-24T00:00:00Z");

test("sigv4: presigned GET matches AWS's documented example", () => {
  // docs.aws.amazon.com/AmazonS3/latest/API/sigv4-query-string-auth.html
  const url = presignUrl(AWS, { url: "https://examplebucket.s3.amazonaws.com/test.txt", expiresSeconds: 86400, now: WHEN });
  assert.equal(url,
    "https://examplebucket.s3.amazonaws.com/test.txt?X-Amz-Algorithm=AWS4-HMAC-SHA256" +
    "&X-Amz-Credential=AKIAIOSFODNN7EXAMPLE%2F20130524%2Fus-east-1%2Fs3%2Faws4_request&X-Amz-Date=20130524T000000Z" +
    "&X-Amz-Expires=86400&X-Amz-SignedHeaders=host&X-Amz-Signature=aeeed9bbccd4d02ee5c0109b86d86835f995330da4c265957d157751f604d404");
});

test("sigv4: header-signed GET matches AWS's documented example", () => {
  // docs.aws.amazon.com/AmazonS3/latest/API/sig-v4-header-based-auth.html (GET Object)
  const h = signRequest(AWS, {
    method: "GET", url: "https://examplebucket.s3.amazonaws.com/test.txt", now: WHEN,
    headers: { range: "bytes=0-9" }, payloadHash: "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855",
  });
  assert.equal(h.Authorization,
    "AWS4-HMAC-SHA256 Credential=AKIAIOSFODNN7EXAMPLE/20130524/us-east-1/s3/aws4_request, " +
    "SignedHeaders=host;range;x-amz-content-sha256;x-amz-date, Signature=f0e8bdb87c964420e857bd35b5d6ed310bd44f0170aba48dd91039c6036bdb41");
});

test("r2: config, link lifetime clamped to 5-15 minutes, signed link shape", () => {
  assert.equal(r2Config({})?.bucket, undefined);
  assert.equal(r2Ttl({}), 600);
  assert.equal(r2Ttl({ R2_URL_TTL: "60" }), 300);
  assert.equal(r2Ttl({ R2_URL_TTL: "86400" }), 900);
  const u = new URL(presignPackDownload("Kinora-Resolve-Pack.zip", { now: WHEN })!);
  assert.equal(u.host, "0123456789abcdef0123456789abcdef.r2.cloudflarestorage.com");
  assert.equal(u.pathname, "/kinora-packs/packs/Kinora-Resolve-Pack.zip");
  assert.equal(u.searchParams.get("X-Amz-Expires"), "600");
  assert.match(u.searchParams.get("X-Amz-Credential")!, /^AKIDR2TEST\/20130524\/auto\/s3\/aws4_request$/);
  assert.match(u.searchParams.get("X-Amz-Signature")!, /^[0-9a-f]{64}$/);
  assert.equal(u.searchParams.get("response-content-disposition"), 'attachment; filename="Kinora-Resolve-Pack.zip"');
});

// ---------------------------------------------------------------- the route

type U = { id: number; email: string; tier: string; tierExpiresAt: Date | null };
const users: Record<string, U> = {
  owner: { id: 201, email: "owner@example.test", tier: "free", tierExpiresAt: null },
  other: { id: 202, email: "other@example.test", tier: "free", tierExpiresAt: null },
  pro: { id: 203, email: "pro@example.test", tier: "pro", tierExpiresAt: null },
};
let server: Server;
let base = "";
before(async () => {
  const app = express();
  app.use(express.json());
  app.use(async (req, _res, next) => {
    const u = users[String(req.get("x-test-user") ?? "")];
    (req as any).user = u ? await withEntitlements({ ...u, password: "", username: null } as any) : undefined;
    (req as any).isAuthenticated = () => !!u;
    next();
  });
  registerCommerceRoutes(app, new Stripe("sk_test_dummy", { apiVersion: "2025-09-30.clover" }));
  server = app.listen(0);
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  await purchaseStore.record({ userId: users.owner.id, product: "pack_starter", stripeSessionId: "test_r2_owner", amountTotal: 2400, currency: "usd" });
});
after(async () => { server?.close(); await new Promise(r => setTimeout(r, 500)); fs.rmSync(TMP, { recursive: true, force: true }); }); // after batched JSON writes land

const get = (p: string, user?: string) => fetch(base + p, { redirect: "manual", headers: user ? { "x-test-user": user } : {} });

test("r2 downloads: the owner is redirected to a short-lived signed R2 link", async () => {
  const r = await get("/api/downloads/pack_starter/resolve", "owner");
  assert.equal(r.status, 302);
  const loc = new URL(r.headers.get("location")!);
  assert.equal(loc.host, "0123456789abcdef0123456789abcdef.r2.cloudflarestorage.com");
  assert.equal(loc.pathname, "/kinora-packs/packs/Kinora-Resolve-Pack.zip");
  assert.ok(Number(loc.searchParams.get("X-Amz-Expires")) <= 900);
  assert.match(r.headers.get("cache-control") ?? "", /no-store/);
  // ?check=1 answers without redirecting; nothing needs to be on the server's disk.
  const c = await get("/api/downloads/pack_starter/resolve?check=1", "owner");
  assert.equal(c.status, 200);
  assert.equal((await c.json()).ready, true);
});

test("r2 downloads: ownership is still enforced (no link for non-owners or signed-out visitors)", async () => {
  const other = await get("/api/downloads/pack_starter/resolve", "other");
  assert.equal(other.status, 403);
  assert.equal(other.headers.get("location"), null);
  const otherPack = await get("/api/downloads/pack_cineprint/rec709", "owner");
  assert.equal(otherPack.status, 403);
  assert.equal(otherPack.headers.get("location"), null);
  const anon = await get("/api/downloads/pack_starter/resolve");
  assert.equal(anon.status, 401);
  assert.equal(anon.headers.get("location"), null);
  // Pro includes both packs.
  const pro = await get("/api/downloads/pack_cineprint/all", "pro");
  assert.equal(pro.status, 302);
});
