/**
 * Shared rolls: invite, join, add frames, nothing visible until the roll
 * develops, metadata stripped, host controls, Free's hosting limit, and
 * account deletion.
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

const TMP = fs.mkdtempSync(path.join(os.tmpdir(), "kinora-rolls-"));
process.env.NODE_ENV = "test";
process.env.DATA_DIR = TMP;
process.env.SESSION_SECRET = "test-only-session-secret-rolls";
process.env.ADMIN_EMAILS = "founder@example.test";
delete process.env.DATABASE_URL; delete process.env.STRIPE_SECRET_KEY; delete process.env.RESEND_API_KEY; delete process.env.ADMIN_STEPUP;
for (const k of ["R2_ACCOUNT_ID", "R2_ACCESS_KEY_ID", "R2_SECRET_ACCESS_KEY", "R2_BUCKET"]) delete process.env[k];

const { default: express } = await import("express");
const { default: sharp } = await import("sharp");
const { registerRoutes } = await import("../api/routes");
const { installBodyParsers, errorHandler } = await import("../middleware/security");
const { checkDevelopAt } = await import("../features/rolls/routes");
const { isDeveloped } = await import("../features/rolls/store");

let server: Server; let base = ""; let ipSeq = 1;
before(async () => {
  const app = express(); installBodyParsers(app);
  const s = await registerRoutes(app); app.use(errorHandler);
  server = s.listen(0); base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});
after(() => { server?.close(); fs.rmSync(TMP, { recursive: true, force: true }); });

function client() {
  let cookie = ""; const ip = `10.9.0.${ipSeq++}`;
  return async (method: string, p: string, body?: unknown, form?: FormData) => {
    const r = await fetch(base + p, { method, headers: { "X-Forwarded-For": ip, ...(form ? {} : { "Content-Type": "application/json" }), ...(cookie ? { Cookie: cookie } : {}) }, body: form ?? (body === undefined ? undefined : JSON.stringify(body)) });
    const set = r.headers.get("set-cookie"); if (set) cookie = set.split(";")[0];
    const type = r.headers.get("content-type") || "";
    const out: any = type.includes("json") ? await r.json().catch(() => null) : Buffer.from(await r.arrayBuffer());
    return { status: r.status, body: out, type };
  };
}
const PW = "Kinora!Rolls2026";
async function person(email: string) { const c = client(); assert.equal((await c("POST", "/api/register", { email, password: PW })).status, 201); return c; }
/** A JPEG with GPS in its EXIF, as a phone would send. */
const photo = (r = 200) => sharp({ create: { width: 500, height: 375, channels: 3, background: { r, g: 120, b: 60 } } })
  .jpeg().withExifMerge({ IFD0: { Make: "TestCam" }, IFD3: { GPSLatitudeRef: "N", GPSLatitude: "29/1 45/1 0/1", GPSLongitudeRef: "W", GPSLongitude: "95/1 22/1 0/1" } } as never).toBuffer();
async function frames(c: ReturnType<typeof client>, rollId: string, n: number) {
  const fd = new FormData();
  for (let i = 0; i < n; i++) fd.append("photos", new Blob([await photo(100 + i)], { type: "image/jpeg" }), `f${i}.jpg`);
  return c("POST", `/api/rolls/${rollId}/frames`, undefined, fd);
}
const later = () => Date.now() + 3600_000;

test("develop time: 5 minutes to 7 days ahead, or when the host says", () => {
  const now = 1_800_000_000_000;
  assert.deepEqual(checkDevelopAt(null, now), { ok: true, at: null });
  assert.equal(checkDevelopAt(now + 60_000, now).ok, false);
  assert.equal(checkDevelopAt(now + 8 * 86400000, now).ok, false);
  assert.equal(checkDevelopAt("soon", now).ok, false);
  assert.deepEqual(checkDevelopAt(now + 3600_000, now), { ok: true, at: now + 3600_000 });
  assert.equal(isDeveloped({ developAt: now - 1, developedAt: null }, now), true);
  assert.equal(isDeveloped({ developAt: null, developedAt: null }, now), false);
  assert.equal(isDeveloped({ developAt: now + 1, developedAt: now - 5 }, now), true);
});

test("invite, join, add frames; nothing shows until the host develops it; then everyone sees every frame", async () => {
  const host = await person("host@example.test"), friend = await person("friend@example.test"), stranger = await person("stranger@example.test");
  assert.equal((await host("POST", "/api/rolls", { name: "", look: "kinora-k1", size: 24 })).status, 400);
  assert.equal((await host("POST", "/api/rolls", { name: "Lagos trip", look: "kinora-k1", size: 20 })).status, 400);
  const made = await host("POST", "/api/rolls", { name: "Lagos trip", look: "kinora-k1", size: 12, developAt: later() });
  assert.equal(made.status, 201, JSON.stringify(made.body));
  const { id, code } = made.body;
  assert.match(code, /^[a-z2-9]{12}$/);

  // The invite says what it is, without sign-in, and shows no frames or people
  const anon = client();
  const inv = await anon("GET", `/api/rolls/invite/${code}`);
  assert.equal(inv.status, 200); assert.equal(inv.body.name, "Lagos trip"); assert.equal(inv.body.joined, false);
  assert.equal(inv.body.frames, undefined); assert.equal(inv.body.people, undefined);
  assert.ok(!JSON.stringify(inv.body).includes("host@example.test"), "the host's email stays private");
  assert.equal((await anon("POST", `/api/rolls/invite/${code}/join`)).status, 401);
  assert.equal((await anon("GET", "/api/rolls/invite/nope")).status, 404);

  // Not in the roll: it doesn't exist for you
  assert.equal((await stranger("GET", `/api/rolls/${id}`)).status, 404);
  assert.equal((await frames(stranger, id, 1)).status, 404);

  assert.equal((await friend("POST", `/api/rolls/invite/${code}/join`)).status, 200);
  assert.equal((await friend("POST", `/api/rolls/invite/${code}/join`)).status, 200, "joining twice is fine");

  const a = await frames(host, id, 3), b = await frames(friend, id, 2);
  assert.equal(a.status, 201, JSON.stringify(a.body)); assert.equal(a.body.added, 3);
  assert.equal(b.body.exposed, 5);

  const before = await friend("GET", `/api/rolls/${id}`);
  assert.equal(before.body.developed, false); assert.deepEqual(before.body.frames, [], "not even your own frames before it develops");
  assert.equal(before.body.mine, 2); assert.equal(before.body.exposed, 5);
  assert.equal(before.body.people.length, 2);
  assert.ok(!JSON.stringify(before.body).includes("@example.test"), "no emails in the roll");

  assert.equal((await friend("POST", `/api/rolls/${id}/develop`)).status, 403, "only the host develops early");
  assert.equal((await host("POST", `/api/rolls/${id}/develop`)).body.developed, true);

  const after = await friend("GET", `/api/rolls/${id}`);
  assert.equal(after.body.frames.length, 5);
  const img = await friend("GET", after.body.frames[0].url);
  assert.equal(img.status, 200); assert.match(img.type, /image\/jpeg/);
  const meta = await sharp(img.body as Buffer).metadata();
  assert.equal(meta.exif, undefined, "EXIF and GPS are stripped");
  assert.equal((await stranger("GET", after.body.frames[0].url)).status, 404);

  // The grid's thumbnail: much smaller, also stripped, and also members-only
  const th = await friend("GET", after.body.frames[0].thumb);
  assert.equal(th.status, 200);
  const tm = await sharp(th.body as Buffer).metadata();
  assert.ok(Math.max(tm.width!, tm.height!) <= 480, `thumb is ${tm.width}x${tm.height}`);
  assert.equal(tm.exif, undefined);
  assert.equal((await stranger("GET", after.body.frames[0].thumb)).status, 404);

  // Developed rolls take no more frames
  assert.equal((await frames(friend, id, 1)).status, 409);
});

test("frames are hidden from the image route until the roll develops; a full roll takes no more", async () => {
  const host = await person("full@example.test");
  const { body: r } = await host("POST", "/api/rolls", { name: "Twelve", look: "kinora-k1", size: 12, developAt: later() });
  const up = await frames(host, r.id, 12);
  assert.equal(up.body.added, 12); assert.equal(up.body.full, true);
  const more = await frames(host, r.id, 1);
  assert.equal(more.status, 409); assert.match(more.body.error, /full/);
  // Ask for a frame image directly (ids aren't listed before develop; read one from the store)
  const { rollStore } = await import("../features/rolls/store");
  const [f] = await rollStore.frames(r.id);
  assert.equal((await host("GET", `/api/rolls/${r.id}/frames/${f.id}/image`)).status, 403);
});

test("Free hosts one roll at a time; joining is unlimited; admins host as Pro", async () => {
  const free = await person("freehost@example.test");
  assert.equal((await free("POST", "/api/rolls", { name: "One", look: "kinora-k1", size: 24 })).status, 201);
  const second = await free("POST", "/api/rolls", { name: "Two", look: "kinora-k1", size: 24 });
  assert.equal(second.status, 402); assert.equal(second.body.code, "roll_limit");

  const founder = await person("founder@example.test");
  for (const n of ["A", "B", "C"]) assert.equal((await founder("POST", "/api/rolls", { name: n, look: "kinora-k1", size: 12 })).status, 201);
  const list = await founder("GET", "/api/rolls");
  assert.equal(list.body.rolls.length, 3); assert.equal(list.body.hostLimit, -1);

  // Developing the first frees Free's slot
  const mine = (await free("GET", "/api/rolls")).body.rolls[0];
  await free("POST", `/api/rolls/${mine.id}/develop`);
  assert.equal((await free("POST", "/api/rolls", { name: "Two", look: "kinora-k1", size: 24 })).status, 201);
});

test("leave, host removes someone, frame removal, delete, account deletion", async () => {
  const host = await person("h2@example.test"), a = await person("a2@example.test"), b = await person("b2@example.test");
  const { body: r } = await host("POST", "/api/rolls", { name: "Party", look: "kinora-k1", size: 36 });
  for (const c of [a, b]) await c("POST", `/api/rolls/invite/${r.code}/join`);
  await frames(a, r.id, 2); await frames(b, r.id, 2); await frames(host, r.id, 1);

  assert.equal((await host("POST", `/api/rolls/${r.id}/leave`)).status, 400, "the host deletes instead of leaving");
  const left = await a("POST", `/api/rolls/${r.id}/leave`);
  assert.equal(left.body.removedFrames, 2);
  assert.equal((await a("GET", `/api/rolls/${r.id}`)).status, 404);

  const view = await host("GET", `/api/rolls/${r.id}`);
  assert.equal(view.body.exposed, 3);
  const bId = view.body.people.find((p: any) => !p.host).id;
  assert.equal((await b("DELETE", `/api/rolls/${r.id}/members/${view.body.people.find((p: any) => p.host).id}`)).status, 403);
  assert.equal((await host("DELETE", `/api/rolls/${r.id}/members/${bId}`)).body.removedFrames, 2);

  await host("POST", `/api/rolls/${r.id}/develop`);
  const dev = await host("GET", `/api/rolls/${r.id}`);
  assert.equal(dev.body.frames.length, 1);
  assert.equal((await host("DELETE", `/api/rolls/${r.id}/frames/${dev.body.frames[0].id}`)).status, 200);
  assert.equal((await host("DELETE", `/api/rolls/${r.id}`)).status, 200);
  assert.equal((await host("GET", `/api/rolls/${r.id}`)).status, 404);

  // Account deletion takes the rolls you host and your frames in others'
  const other = await person("other2@example.test");
  const { body: r2 } = await other("POST", "/api/rolls", { name: "Theirs", look: "kinora-k1", size: 12 });
  await host("POST", `/api/rolls/invite/${r2.code}/join`); await frames(host, r2.id, 2);
  const { body: r3 } = await host("POST", "/api/rolls", { name: "Mine", look: "kinora-k1", size: 12 });
  const del = await host("POST", "/api/account/delete", { password: PW, confirm: "DELETE" });
  assert.ok(del.status === 200 || del.status === 204, `account delete: ${del.status} ${JSON.stringify(del.body)}`);
  const theirs = await other("GET", `/api/rolls/${r2.id}`);
  assert.equal(theirs.body.exposed, 0); assert.equal(theirs.body.people.length, 1);
  const { rollStore } = await import("../features/rolls/store");
  assert.equal(await rollStore.get(r3.id), null);
});

test("develop notices: once per roll, never to the host who developed it, skip unsubscribed; seen and myFrames", async () => {
  const { setRollMailer, notifyDeveloped } = await import("../features/rolls/notify");
  const { rollStore } = await import("../features/rolls/store");
  const { emailStore } = await import("../features/email/sendStore");
  const sent: { to: string; subject: string; url: string; frames: number; people: number }[] = [];
  setRollMailer(async (to, o) => { sent.push({ to, subject: o.rollName, url: o.url, frames: o.frames, people: o.people }); return { sent: true }; });
  try {
    const host = await person("n-host@example.test"), a = await person("n-a@example.test"), b = await person("n-b@example.test");
    await emailStore.suppress("n-b@example.test", "unsubscribed");
    const { body: r } = await host("POST", "/api/rolls", { name: "Notice me", look: "kinora-k1", size: 12, developAt: later() });
    for (const c of [a, b]) await c("POST", `/api/rolls/invite/${r.code}/join`);
    await frames(a, r.id, 2); await frames(host, r.id, 1);

    const before = (await a("GET", "/api/rolls")).body.rolls[0];
    assert.equal(before.myFrames, 2); assert.equal(before.unseen, false, "not developed yet");
    assert.equal((await b("GET", "/api/rolls")).body.rolls[0].myFrames, 0);

    await host("POST", `/api/rolls/${r.id}/develop`);
    await new Promise((res) => setTimeout(res, 100)); // the notice goes out after the response
    assert.deepEqual(sent.map((s) => s.to), ["n-a@example.test"], "not the host (it was them), not the unsubscribed friend");
    assert.equal(sent[0].frames, 3); assert.equal(sent[0].people, 3);
    assert.match(sent[0].url, new RegExp(`/rolls/${r.id}$`));

    // A second notice (another server, a sweep) does nothing
    const again = await notifyDeveloped((await rollStore.get(r.id))!);
    assert.equal(again.claimed, false); assert.equal(sent.length, 1);

    // Unseen until they open it; the host's own view counts too
    assert.equal((await a("GET", "/api/rolls")).body.rolls[0].unseen, true);
    await a("GET", `/api/rolls/${r.id}`);
    assert.equal((await a("GET", "/api/rolls")).body.rolls[0].unseen, false);
    assert.equal((await b("GET", "/api/rolls")).body.rolls[0].unseen, true);
  } finally { setRollMailer(null); }
});

test("the sweep announces timed rolls once their time passes, everyone included; old rolls stay quiet", async () => {
  const { setRollMailer, sweepDevelopedRolls } = await import("../features/rolls/notify");
  const { rollStore } = await import("../features/rolls/store");
  const sent: string[] = [];
  setRollMailer(async (to) => { sent.push(to); return { sent: true }; });
  try {
    const host = await person("s-host@example.test"), a = await person("s-a@example.test");
    const { body: r } = await host("POST", "/api/rolls", { name: "Overnight", look: "kinora-k1", size: 12, developAt: later() });
    await a("POST", `/api/rolls/invite/${r.code}/join`);
    await frames(a, r.id, 1);
    const other = await person("s-old@example.test");
    const made = await other("POST", "/api/rolls", { name: "Old", look: "kinora-k1", size: 12, developAt: later() });
    assert.equal(made.status, 201); const old = made.body;

    const now = Date.now();
    assert.equal((await sweepDevelopedRolls(now)).rolls, 0, "nothing due yet");
    // Time passes: one roll developed a minute ago, the other two days ago (before this feature, say)
    await rollStore.update({ ...(await rollStore.get(r.id))!, developAt: now - 60_000 });
    await rollStore.update({ ...(await rollStore.get(old.id))!, developAt: now - 2 * 86400000 });

    assert.equal((await sweepDevelopedRolls(now)).rolls, 1);
    assert.deepEqual(sent.sort(), ["s-a@example.test", "s-host@example.test"]);
    assert.equal((await sweepDevelopedRolls(now + 60_000)).rolls, 0, "announced once");
    assert.equal(sent.length, 2, "the two-day-old roll is never emailed");
    assert.equal((await rollStore.get(old.id))!.notifiedAt ?? null, null);
  } finally { setRollMailer(null); }
});

test("removing a frame deletes its thumbnail too; frames from before thumbnails fall back to the full photo", async () => {
  const host = await person("thumbs@example.test");
  const { body: r } = await host("POST", "/api/rolls", { name: "Thumbs", look: "kinora-k1", size: 12 });
  // A phone-sized, detailed photo (noise compresses badly, like real texture)
  const big = await sharp({ create: { width: 2400, height: 1600, channels: 3, noise: { type: "gaussian", mean: 128, sigma: 30 } } } as never).jpeg({ quality: 90 }).toBuffer();
  const fd = new FormData(); fd.append("photos", new Blob([big], { type: "image/jpeg" }), "big.jpg");
  assert.equal((await host("POST", `/api/rolls/${r.id}/frames`, undefined, fd)).status, 201);
  const { rollStore } = await import("../features/rolls/store");
  const { media } = await import("../features/community/media");
  const [f] = await rollStore.frames(r.id);
  assert.ok(f.thumbKey, "new frames get a thumbnail");
  const full = (await media().get(f.key))!.data, thumb = (await media().get(f.thumbKey!))!.data;
  const tm = await sharp(thumb).metadata();
  assert.equal(Math.max(tm.width!, tm.height!), 480);
  assert.ok(thumb.length * 4 < full.length, `thumb ${thumb.length} B vs full ${full.length} B`);
  // An older frame without a thumbnail: ?size=thumb serves the full photo
  await rollStore.addFrame({ id: "oldframe1", rollId: r.id, userId: f.userId, key: f.key, width: f.width, height: f.height, createdAt: Date.now() }, 12);
  await host("POST", `/api/rolls/${r.id}/develop`);
  const old = await host("GET", `/api/rolls/${r.id}/frames/oldframe1/image?size=thumb`);
  assert.equal(old.status, 200);
  assert.equal((old.body as Buffer).length, (await media().get(f.key))!.data.length);
  await rollStore.removeFrame("oldframe1");
  assert.equal((await host("DELETE", `/api/rolls/${r.id}/frames/${f.id}`)).status, 200);
  assert.equal(await media().get(f.thumbKey!), null, "thumbnail deleted with its frame");
  assert.equal(await media().get(f.key), null);
});

test("roll again with the same people: invites, not auto-joins; accept, decline, emails, plan limit", async () => {
  const { setRollAgainMailer } = await import("../features/rolls/notify");
  const { nextRollName } = await import("../features/rolls/routes");
  assert.equal(nextRollName("Lagos weekend"), "Lagos weekend 2");
  assert.equal(nextRollName("Lagos weekend 2"), "Lagos weekend 3");
  const mails: { to: string; by: string | null; roll: string; from: string }[] = [];
  setRollAgainMailer(async (to, o) => { mails.push({ to, by: o.by, roll: o.rollName, from: o.fromRoll }); return { sent: true }; });
  try {
    const host = await person("again-h@example.test"), a = await person("again-a@example.test"), b = await person("again-b@example.test"), outsider = await person("again-x@example.test");
    await a("PATCH", "/api/community/me", { handle: "ada.again", displayName: "Ada" });
    const { body: r } = await host("POST", "/api/rolls", { name: "Lagos weekend", look: "kinora-k1", size: 12 });
    for (const c of [a, b]) await c("POST", `/api/rolls/invite/${r.code}/join`);
    await frames(a, r.id, 1);

    assert.equal((await a("POST", `/api/rolls/${r.id}/again`, {})).status, 409, "not before it develops");
    await host("POST", `/api/rolls/${r.id}/develop`);
    assert.equal((await outsider("POST", `/api/rolls/${r.id}/again`, {})).status, 404, "only people on the roll");

    // A member (not the host) starts the next one and hosts it; name and look carry over
    const next = await a("POST", `/api/rolls/${r.id}/again`, { developAt: Date.now() + 3600_000 });
    assert.equal(next.status, 201, JSON.stringify(next.body));
    assert.equal(next.body.name, "Lagos weekend 2"); assert.equal(next.body.look, "kinora-k1"); assert.equal(next.body.size, 12);
    assert.equal(next.body.host, true); assert.equal(next.body.invited, 2);
    await new Promise((res) => setTimeout(res, 50));
    assert.deepEqual(mails.map((m) => m.to).sort(), ["again-b@example.test", "again-h@example.test"]);
    assert.equal(mails[0].by, "Ada"); assert.equal(mails[0].from, "Lagos weekend");

    // Invited, not added: the roll isn't theirs until they say yes
    assert.equal((await b("GET", `/api/rolls/${next.body.id}`)).status, 404);
    const list = await b("GET", "/api/rolls");
    assert.equal(list.body.invites.length, 1); assert.equal(list.body.invites[0].by, "Ada"); assert.equal(list.body.invites[0].from, "Lagos weekend");
    assert.equal((await outsider("POST", `/api/rolls/${next.body.id}/accept`)).status, 404, "no invite, no entry");

    assert.equal((await b("POST", `/api/rolls/${next.body.id}/accept`)).status, 200);
    assert.equal((await b("GET", `/api/rolls/${next.body.id}`)).status, 200);
    assert.equal((await b("GET", "/api/rolls")).body.invites.length, 0);

    assert.equal((await host("POST", `/api/rolls/${next.body.id}/decline`)).status, 200);
    assert.equal((await host("GET", "/api/rolls")).body.invites.length, 0);
    assert.equal((await host("GET", `/api/rolls/${next.body.id}`)).status, 404);

    // Free's one-roll limit applies to rolling again too
    const third = await a("POST", `/api/rolls/${r.id}/again`, { name: "Another" });
    assert.equal(third.status, 402); assert.equal(third.body.code, "roll_limit");
  } finally { setRollAgainMailer(null); }
});
