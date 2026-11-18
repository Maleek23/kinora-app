/**
 * Prebuilt Brotli/gzip copies: picked from Accept-Encoding, right Content-Type,
 * never outside the build folder, plain file when there's no copy.
 *
 *   npm run test:server
 */
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import zlib from "node:zlib";
import http from "node:http";
import type { AddressInfo } from "node:net";
import express from "express";
import { pickEncoding, precompressed } from "../utils/precompressed";

const DIR = fs.mkdtempSync(path.join(os.tmpdir(), "kinora-precomp-"));
const JS = "console.log('kinora');\n".repeat(400);
fs.mkdirSync(path.join(DIR, "assets"));
fs.writeFileSync(path.join(DIR, "assets/app.js"), JS);
fs.writeFileSync(path.join(DIR, "assets/app.js.br"), zlib.brotliCompressSync(JS));
fs.writeFileSync(path.join(DIR, "assets/app.js.gz"), zlib.gzipSync(JS));
fs.writeFileSync(path.join(DIR, "assets/plain.css"), "body{color:red}");
fs.writeFileSync(path.join(os.tmpdir(), "outside.js.br"), "secret");

let server: http.Server; let base = "";
before(async () => {
  const app = express();
  app.use("/assets", precompressed(path.join(DIR, "assets"), "public, max-age=31536000, immutable"));
  app.use("/assets", express.static(path.join(DIR, "assets")));
  server = app.listen(0); base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});
after(() => { server?.close(); fs.rmSync(DIR, { recursive: true, force: true }); });

// node:http so the response isn't decompressed for us
const get = (p: string, enc?: string) => new Promise<{ status: number; headers: http.IncomingHttpHeaders; body: Buffer }>((res, rej) => {
  http.get(base + p, { headers: enc ? { "Accept-Encoding": enc } : {} }, (r) => { const c: Buffer[] = []; r.on("data", (d) => c.push(d)); r.on("end", () => res({ status: r.statusCode!, headers: r.headers, body: Buffer.concat(c) })); }).on("error", rej);
});

test("Accept-Encoding: Brotli first, then gzip; q=0 means no", () => {
  assert.equal(pickEncoding("gzip, deflate, br"), "br");
  assert.equal(pickEncoding("gzip"), "gzip");
  assert.equal(pickEncoding("br;q=0, gzip"), "gzip");
  assert.equal(pickEncoding("identity"), null);
  assert.equal(pickEncoding(undefined), null);
});

test("serves the Brotli or gzip copy with the original type, else the plain file", async () => {
  const br = await get("/assets/app.js", "gzip, br");
  assert.equal(br.status, 200); assert.equal(br.headers["content-encoding"], "br");
  assert.match(String(br.headers["content-type"]), /javascript/); assert.equal(br.headers["vary"], "Accept-Encoding");
  assert.match(String(br.headers["cache-control"]), /immutable/);
  assert.equal(zlib.brotliDecompressSync(br.body).toString(), JS);
  assert.ok(br.body.length < JS.length / 10);

  const gz = await get("/assets/app.js", "gzip");
  assert.equal(gz.headers["content-encoding"], "gzip"); assert.equal(zlib.gunzipSync(gz.body).toString(), JS);

  const plain = await get("/assets/app.js");
  assert.equal(plain.headers["content-encoding"], undefined); assert.equal(plain.body.toString(), JS);

  const nocopy = await get("/assets/plain.css", "br");
  assert.equal(nocopy.status, 200); assert.equal(nocopy.headers["content-encoding"], undefined);
});

test("never serves a file outside the build folder", async () => {
  const r = await get("/assets/..%2F..%2Foutside.js", "br");
  assert.notEqual(r.body.toString(), "secret");
});
