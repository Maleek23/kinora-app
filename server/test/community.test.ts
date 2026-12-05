/**
 * Community: profiles keep phone and email private; posts are stripped of
 * metadata; report, block, moderation and account deletion work.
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

const TMP = fs.mkdtempSync(path.join(os.tmpdir(), "kinora-community-"));
process.env.NODE_ENV = "test";
process.env.DATA_DIR = TMP;
process.env.SESSION_SECRET = "test-only-session-secret-community";
process.env.ADMIN_EMAILS = "founder@example.test";
delete process.env.DATABASE_URL; delete process.env.STRIPE_SECRET_KEY; delete process.env.RESEND_API_KEY; delete process.env.ADMIN_STEPUP;
for (const k of ["R2_ACCOUNT_ID", "R2_ACCESS_KEY_ID", "R2_SECRET_ACCESS_KEY", "R2_BUCKET"]) delete process.env[k];

const { default: express } = await import("express");
const { default: sharp } = await import("sharp");
const { registerRoutes } = await import("../api/routes");
const { installBodyParsers, errorHandler } = await import("../middleware/security");
const { handleError } = await import("../features/community/routes");

let server: Server; let base = ""; let ipSeq = 1;
before(async () => {
  const app = express(); installBodyParsers(app);
  const s = await registerRoutes(app); app.use(errorHandler);
  server = s.listen(0); base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});
after(() => { server?.close(); fs.rmSync(TMP, { recursive: true, force: true }); });

function client() {
  let cookie = ""; const ip = `10.8.0.${ipSeq++}`;
  const go = async (method: string, p: string, body?: unknown, form?: FormData) => {
    const r = await fetch(base + p, { method, headers: { "X-Forwarded-For": ip, ...(form ? {} : { "Content-Type": "application/json" }), ...(cookie ? { Cookie: cookie } : {}) }, body: form ?? (body === undefined ? undefined : JSON.stringify(body)) });
    const set = r.headers.get("set-cookie"); if (set) cookie = set.split(";")[0];
    const type = r.headers.get("content-type") || "";
    const out: any = type.includes("json") ? await r.json().catch(() => null) : Buffer.from(await r.arrayBuffer());
    return { status: r.status, body: out };
  };
  return go;
}
const PW = "Kinora!Community2026";
/** A JPEG with GPS in its EXIF, as a phone would send. */
async function photoWithGps() {
  return sharp({ create: { width: 400, height: 300, channels: 3, background: { r: 200, g: 120, b: 60 } } })
    .jpeg().withExifMerge({ IFD0: { Make: "TestCam", ImageDescription: "home address here" }, IFD3: { GPSLatitudeRef: "N", GPSLatitude: "29/1 45/1 0/1", GPSLongitudeRef: "W", GPSLongitude: "95/1 22/1 0/1" } } as never).toBuffer();
}
async function post(c: ReturnType<typeof client>, caption = "Tokyo at night") {
  const fd = new FormData();
  fd.append("after", new Blob([await photoWithGps()], { type: "image/jpeg" }), "a.jpg");
  fd.append("caption", caption); fd.append("look", "film-500t"); fd.append("lookName", "N-500T Night Cine"); fd.append("recipe", "KN1-abc123");
  return c("POST", "/api/community/posts", undefined, fd);
}

test("handle rules", () => {
  assert.equal(handleError("ab"), handleError("ab") && handleError("ab")); // too short -> message
  assert.ok(handleError("ab")); assert.ok(handleError("-bad")); assert.ok(handleError("admin")); assert.ok(handleError("kinora_team"));
  assert.equal(handleError("maleek.film"), null); assert.equal(handleError("tokyo_2026"), null);
});

test("profiles: public handle, private phone and email; handles are unique", async () => {
  const a = client(), b = client();
  await a("POST", "/api/register", { email: "maker@example.test", password: PW });
  await b("POST", "/api/register", { email: "other@example.test", password: PW });
  const set = await a("PATCH", "/api/community/me", { handle: "@Maker.Film", displayName: "Maker", phone: "+1 346 555 0100", bio: "Film looks", website: "maker.example", instagram: "@maker" });
  assert.equal(set.status, 200, JSON.stringify(set.body)); assert.equal(set.body.handle, "maker.film");
  assert.equal((await b("PATCH", "/api/community/me", { handle: "maker.film" })).status, 409);
  assert.equal((await a("PATCH", "/api/community/me", { phone: "call me maybe" })).status, 400);

  const me = await a("GET", "/api/community/me");
  assert.equal(me.body.private.phone, "+1 346 555 0100"); assert.equal(me.body.private.email, "maker@example.test");
  const pub = await b("GET", "/api/community/u/maker.film");
  assert.equal(pub.status, 200); assert.equal(pub.body.displayName, "Maker"); assert.equal(pub.body.website, "https://maker.example/");
  const raw = JSON.stringify(pub.body);
  assert.ok(!raw.includes("346") && !raw.includes("maker@example.test"), "phone and email never appear publicly");
});

test("posting needs the guidelines; the image loses its metadata; likes count", async () => {
  const a = client(), b = client();
  await a("POST", "/api/login", { email: "maker@example.test", password: PW });
  await b("POST", "/api/login", { email: "other@example.test", password: PW });
  assert.equal((await post(a)).body.code, "guidelines");
  await a("POST", "/api/community/guidelines");
  const r = await post(a);
  assert.equal(r.status, 201, JSON.stringify(r.body));
  const p = r.body.post;
  assert.equal(p.author.handle, "maker.film"); assert.equal(p.lookName, "N-500T Night Cine");
  const img = await b("GET", p.after);
  assert.equal(img.status, 200);
  const meta = await sharp(img.body as Buffer).metadata();
  assert.equal(meta.exif, undefined, "no EXIF (so no GPS) in what's served");

  const feed = await b("GET", "/api/community/feed");
  assert.equal(feed.body.posts[0].id, p.id);
  assert.deepEqual((await b("POST", `/api/community/posts/${p.id}/like`)).body, { liked: true, likes: 1 });
  assert.equal((await b("GET", "/api/community/feed")).body.posts[0].liked, true);
  assert.deepEqual((await b("POST", `/api/community/posts/${p.id}/like`)).body, { liked: false, likes: 0 });
});

test("three reports hide a post; the founder admin reviews it; blocks and deletes work", async () => {
  const author = client();
  await author("POST", "/api/register", { email: "author@example.test", password: PW });
  await author("PATCH", "/api/community/me", { handle: "author" });
  await author("POST", "/api/community/guidelines");
  const p = (await post(author, "reported")).body.post;

  for (let i = 0; i < 3; i++) {
    const r = client();
    await r("POST", "/api/register", { email: `r${i}@example.test`, password: PW });
    const rep = await r("POST", `/api/community/posts/${p.id}/report`, { reason: "spam" });
    assert.equal(rep.body.hidden, i === 2);
  }
  const viewer = client();
  assert.ok(!(await viewer("GET", "/api/community/feed")).body.posts.some((x: any) => x.id === p.id), "hidden from the feed");

  const founder = client();
  await founder("POST", "/api/register", { email: "founder@example.test", password: PW });
  const q = await founder("GET", "/api/admin/community");
  assert.equal(q.status, 200, JSON.stringify(q.body));
  assert.ok(q.body.queue.some((x: any) => x.post.id === p.id && x.reports.length === 3));
  assert.equal((await founder("POST", `/api/admin/community/posts/${p.id}`, { action: "restore" })).status, 200);
  assert.ok((await viewer("GET", "/api/community/feed")).body.posts.some((x: any) => x.id === p.id), "restored");
  assert.equal((await viewer("GET", "/api/admin/community")).status, 401);

  // Block: the viewer stops seeing the author
  await viewer("POST", "/api/register", { email: "viewer@example.test", password: PW });
  await viewer("POST", "/api/community/block/author", { on: true });
  assert.ok(!(await viewer("GET", "/api/community/feed")).body.posts.some((x: any) => x.id === p.id));

  // Only the author (or admin) deletes; the image goes with it
  assert.equal((await viewer("DELETE", `/api/community/posts/${p.id}`)).status, 403);
  assert.equal((await author("DELETE", `/api/community/posts/${p.id}`)).status, 200);
  assert.equal((await viewer("GET", p.after)).status, 404);
});

test("follow: counts, the Following feed, notifications for follows and likes, block undoes follows", async () => {
  const star = client(), fan = client(), lurker = client();
  await star("POST", "/api/register", { email: "star@example.test", password: PW });
  await star("PATCH", "/api/community/me", { handle: "star" });
  await star("POST", "/api/community/guidelines");
  await fan("POST", "/api/register", { email: "fan@example.test", password: PW });
  await fan("PATCH", "/api/community/me", { handle: "fan" });
  await lurker("POST", "/api/register", { email: "lurker@example.test", password: PW });
  const p = (await post(star, "followed post")).body.post;

  assert.deepEqual((await fan("GET", "/api/community/feed?tab=following")).body.posts, [], "follows nobody yet");
  assert.equal((await fan("POST", "/api/community/follow/star")).status, 200);
  assert.equal((await fan("POST", "/api/community/follow/fan")).status, 400, "not yourself");
  const prof = await fan("GET", "/api/community/u/star");
  assert.equal(prof.body.followers, 1); assert.equal(prof.body.followed, true);
  assert.equal((await fan("GET", "/api/community/u/fan")).body.following, 1);
  assert.deepEqual((await fan("GET", "/api/community/feed?tab=following")).body.posts.map((x: any) => x.id), [p.id]);
  assert.deepEqual((await lurker("GET", "/api/community/feed?tab=following")).body.posts, [], "signed out or following nobody: empty");
  assert.deepEqual((await lurker("GET", "/api/community/u/star/followers")).body.people.map((x: any) => x.handle), ["fan"]);

  await fan("POST", `/api/community/posts/${p.id}/like`);
  await fan("POST", `/api/community/posts/${p.id}/like`); await fan("POST", `/api/community/posts/${p.id}/like`); // unlike, like again
  const n = await star("GET", "/api/community/notifications");
  assert.equal(n.status, 200);
  assert.deepEqual(n.body.items.map((i: any) => i.kind).sort(), ["follow", "like"], "one of each, no pile-up");
  assert.equal(n.body.unread, 2);
  assert.equal(n.body.items.find((i: any) => i.kind === "like").post.id, p.id);
  assert.ok(!JSON.stringify(n.body).includes("fan@example.test"), "no emails in notifications");
  await star("POST", "/api/community/notifications/read");
  assert.equal((await star("GET", "/api/community/notifications")).body.unread, 0);
  assert.equal((await lurker("GET", "/api/community/notifications")).status, 200);

  // Blocking removes the follow both ways, and the blocked person can't follow back
  await star("POST", "/api/community/block/fan", { on: true });
  assert.equal((await lurker("GET", "/api/community/u/star")).body.followers, 0);
  assert.equal((await fan("POST", "/api/community/follow/star")).status, 404);
  assert.deepEqual((await star("GET", "/api/community/notifications")).body.items, [], "a blocked person's notifications go away");
});

test("account deletion removes the profile and posts", async () => {
  const a = client();
  await a("POST", "/api/register", { email: "leaver@example.test", password: PW });
  await a("PATCH", "/api/community/me", { handle: "leaver" });
  await a("POST", "/api/community/guidelines");
  const p = (await post(a)).body.post;
  const del = await a("POST", "/api/account/delete", { password: PW, confirm: "DELETE" });
  assert.ok(del.status < 300, JSON.stringify(del.body));
  const v = client();
  assert.equal((await v("GET", "/api/community/u/leaver")).status, 404);
  assert.equal((await v("GET", p.after)).status, 404);
});
