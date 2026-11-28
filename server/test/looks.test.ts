/**
 * Account looks: isolation, .kinora validation, sync cursors, tombstones,
 * last-writer-wins, preferences, body limits and account deletion.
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

const TMP = fs.mkdtempSync(path.join(os.tmpdir(), "kinora-looks-"));
process.env.NODE_ENV = "test";
process.env.DATA_DIR = TMP;
process.env.SESSION_SECRET = "test-only-session-secret-looks";
process.env.ADMIN_EMAILS = "founder@example.test";
delete process.env.DATABASE_URL;
delete process.env.STRIPE_SECRET_KEY;
delete process.env.RESEND_API_KEY;
delete process.env.ADMIN_STEPUP;
for (const k of ["R2_ACCOUNT_ID", "R2_ACCESS_KEY_ID", "R2_SECRET_ACCESS_KEY", "R2_BUCKET"]) delete process.env[k];

const { default: express } = await import("express");
const { registerRoutes } = await import("../api/routes");
const { installBodyParsers, errorHandler } = await import("../middleware/security");
const { storage } = await import("../core/storage");

let server: Server;
let base = "";
let ipSeq = 1;

before(async () => {
  const app = express();
  installBodyParsers(app);
  const httpServer = await registerRoutes(app);
  app.use(errorHandler);
  server = httpServer.listen(0);
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});
after(() => { server?.close(); fs.rmSync(TMP, { recursive: true, force: true }); });

/** A tiny client with its own cookie, from its own IP (the auth limiter is per IP). */
function client() {
  let cookie = "";
  const ip = `10.11.0.${ipSeq++}`;
  return async (method: string, p: string, body?: unknown, raw?: string) => {
    const r = await fetch(base + p, {
      method,
      headers: { "Content-Type": "application/json", "X-Forwarded-For": ip, ...(cookie ? { Cookie: cookie } : {}) },
      body: raw ?? (body === undefined ? undefined : JSON.stringify(body)),
    });
    const set = r.headers.get("set-cookie");
    if (set) cookie = set.split(";")[0];
    const type = r.headers.get("content-type") || "";
    const out: any = type.includes("json") ? await r.json().catch(() => null) : await r.text();
    return { status: r.status, body: out, type, headers: r.headers };
  };
}
const PW = "Kinora!Looks2026";
async function person(email: string) {
  const c = client();
  const r = await c("POST", "/api/register", { email, password: PW });
  assert.equal(r.status, 201, JSON.stringify(r.body));
  return { c, id: r.body.id as number };
}

function lookFile(name = "Test look", extra: Record<string, unknown> = {}) {
  return JSON.stringify({
    format: "kinora-look",
    version: 1,
    name,
    created: new Date().toISOString(),
    app: "Kinora",
    stock: { id: "kinora-k1", name: "Kinora K1" },
    settings: { exposure: 0.25, grain: 0.3 },
    ...extra,
  });
}
const change = (localId: string, file: string, clientUpdatedAt: number, extra: Record<string, unknown> = {}) => ({ localId, file, clientUpdatedAt, ...extra });
const sync = (c: ReturnType<typeof client>, changes: unknown[], extra: Record<string, unknown> = {}) => c("POST", "/api/looks/sync", { changes, ...extra });

test("looks are account-scoped; sync returns metadata, not the file", async () => {
  const a = await person("a-looks@example.test");
  const b = await person("b-looks@example.test");
  const t = Date.now();
  const text = lookFile("A look");

  const made = await sync(a.c, [change("look-a", text, t, { thumb: "data:image/jpeg;base64,AAA" })]);
  assert.equal(made.status, 200, JSON.stringify(made.body));
  assert.deepEqual(made.body.rejected, []);
  const row = made.body.looks.find((l: any) => l.localId === "look-a");
  assert.ok(row);
  assert.equal(row.name, "A look");
  assert.equal(row.file, undefined, "the list carries metadata, not the file");
  assert.equal(row.thumb, "data:image/jpeg;base64,AAA");
  assert.equal(typeof row.updatedAt, "number");

  // Another account sees nothing and can't read the file.
  const bList = await b.c("GET", "/api/looks");
  assert.equal(bList.status, 200);
  assert.deepEqual(bList.body.looks, []);
  assert.equal((await b.c("GET", "/api/looks/look-a/file")).status, 404);
  assert.equal((await b.c("GET", "/api/looks/look-a")).status, 404);

  const file = await a.c("GET", "/api/looks/look-a/file");
  assert.equal(file.status, 200);
  assert.match(file.type, /application\/json/);
  assert.equal(file.body.name, "A look");
  assert.match(file.headers.get("content-disposition") || "", /\.kinora/);
});

test("a newer device edit wins; an older one is refused without losing the newer look", async () => {
  const { c } = await person("lww@example.test");
  const t = Date.now();
  await sync(c, [change("lww", lookFile("First"), t)]);

  const older = await sync(c, [change("lww", lookFile("Older"), t - 1000)]);
  assert.equal(older.status, 200);
  assert.equal(older.body.looks.find((l: any) => l.localId === "lww").name, "First");

  const newer = await sync(c, [change("lww", lookFile("Newer"), t + 1000)]);
  assert.equal(newer.body.looks.find((l: any) => l.localId === "lww").name, "Newer");
  const file = await c("GET", "/api/looks/lww/file");
  assert.equal(file.body.name, "Newer");
});

test("tombstones sync, hide the file, and can be restored", async () => {
  const { c } = await person("tomb@example.test");
  const t = Date.now();
  await sync(c, [change("gone", lookFile("Gone"), t)]);

  const deleted = await sync(c, [{ localId: "gone", clientUpdatedAt: t + 1, deletedAt: t + 1 }]);
  assert.equal(deleted.status, 200);
  const tomb = deleted.body.looks.find((l: any) => l.localId === "gone");
  assert.equal(tomb.deletedAt, t + 1);
  assert.equal((await c("GET", "/api/looks/gone/file")).status, 404);

  const list = await c("GET", "/api/looks");
  assert.equal(list.body.looks.find((l: any) => l.localId === "gone").deletedAt, t + 1);

  const restored = await sync(c, [change("gone", lookFile("Back"), t + 2)]);
  assert.equal(restored.body.looks.find((l: any) => l.localId === "gone").deletedAt, null);
  assert.equal((await c("GET", "/api/looks/gone/file")).status, 200);

  // The convenience DELETE route also writes a tombstone.
  assert.equal((await c("DELETE", "/api/looks/gone")).status, 200);
  assert.equal((await c("GET", "/api/looks/gone")).status, 404);
});

test("preferences are last-writer-wins", async () => {
  const { c } = await person("prefs@example.test");
  const t = Date.now();
  const first = await sync(c, [], { prefs: { hidden: ["k:a"], favs: ["s:b"], categories: ["Film"], updatedAt: t } });
  assert.deepEqual(first.body.prefs.hidden, ["k:a"]);

  const older = await sync(c, [], { prefs: { hidden: [], favs: [], categories: [], updatedAt: t - 1 } });
  assert.deepEqual(older.body.prefs.hidden, ["k:a"]);

  const newer = await sync(c, [], { prefs: { hidden: ["k:c"], favs: [], categories: [], updatedAt: t + 1 } });
  assert.deepEqual(newer.body.prefs.hidden, ["k:c"]);
  assert.deepEqual((await c("GET", "/api/looks")).body.prefs.hidden, ["k:c"]);
});

test("an invalid .kinora file is rejected, but the rest of the batch is saved", async () => {
  const { c } = await person("valid@example.test");
  const t = Date.now();
  const r = await sync(c, [change("bad", "{}", t), change("good", lookFile("Good"), t)]);
  assert.equal(r.status, 200);
  assert.equal(r.body.rejected.length, 1);
  assert.equal(r.body.rejected[0].localId, "bad");
  assert.ok(r.body.looks.some((l: any) => l.localId === "good"));
  assert.equal((await c("GET", "/api/looks/bad")).status, 404);
});

test("the sync route accepts a 2 MB look body, above the default 1 MB cap", async () => {
  const { c } = await person("big@example.test");
  const big = JSON.stringify({ changes: [{ localId: "big", file: "x".repeat(2_000_000), clientUpdatedAt: Date.now() }] });
  const r = await c("POST", "/api/looks/sync", undefined, big);
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(r.body.rejected.length, 1);
});

test("the server cursor returns only what changed since the last sync", async () => {
  const { c } = await person("cursor@example.test");
  const t = Date.now();
  const first = await sync(c, [change("one", lookFile("One"), t)]);
  const cursor = first.body.serverTime;
  await sync(c, [change("two", lookFile("Two"), t + 1)]);
  const since = await c("GET", `/api/looks?since=${cursor}`);
  assert.ok(since.body.looks.some((l: any) => l.localId === "two"));
  assert.equal(since.body.looks.some((l: any) => l.localId === "one"), false);
});

test("account deletion removes looks and preferences", async () => {
  const { c, id } = await person("leaver-looks@example.test");
  const t = Date.now();
  await sync(c, [change("del", lookFile("Delete me"), t)], {
    prefs: { hidden: ["k:x"], favs: [], categories: [], updatedAt: t },
  });
  assert.ok(await storage.getLook(id, "del"));
  assert.ok(await storage.getLookPrefs(id));

  const del = await c("POST", "/api/account/delete", { password: PW, confirm: "DELETE" });
  assert.equal(del.status, 200);
  assert.equal(await storage.getLook(id, "del"), null);
  assert.equal(await storage.getLookPrefs(id), null);
});
