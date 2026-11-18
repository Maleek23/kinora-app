import fs from "node:fs";
import path from "node:path";
import type { NextFunction, Request, Response } from "express";

/**
 * Serve the Brotli or gzip copy of a built text file (written at build time by
 * scripts/precompress.mjs) when the browser accepts it. A first visit drops
 * from about 3.5 MB to about 1.9 MB, which matters on Render's 5 GB of free
 * bandwidth, and it costs no CPU per request.
 */

const TYPES: Record<string, string> = {
  ".js": "text/javascript; charset=utf-8", ".mjs": "text/javascript; charset=utf-8", ".css": "text/css; charset=utf-8",
  ".html": "text/html; charset=utf-8", ".svg": "image/svg+xml", ".json": "application/json; charset=utf-8",
  ".txt": "text/plain; charset=utf-8", ".xml": "application/xml; charset=utf-8", ".map": "application/json; charset=utf-8", ".wasm": "application/wasm",
};

/** The encoding to send, from Accept-Encoding: Brotli first, then gzip, else none. */
export function pickEncoding(accept: string | undefined): "br" | "gzip" | null {
  const a = (accept || "").toLowerCase();
  const allowed = (name: string) => {
    const m = new RegExp(`(?:^|,)\\s*${name}\\s*(?:;\\s*q=([0-9.]+))?`).exec(a);
    return !!m && (m[1] === undefined || Number(m[1]) > 0);
  };
  if (allowed("br")) return "br";
  if (allowed("gzip")) return "gzip";
  return null;
}

/**
 * Sends `file` (an absolute path inside the build) compressed when a copy
 * exists and the browser takes it. Returns false when it didn't send anything.
 */
export function sendPrecompressed(req: Request, res: Response, file: string, cache?: string): boolean {
  const ext = path.extname(file).toLowerCase();
  const type = TYPES[ext];
  if (!type) return false;
  const enc = pickEncoding(req.headers["accept-encoding"] as string | undefined);
  if (!enc) return false;
  const alt = file + (enc === "br" ? ".br" : ".gz");
  if (!fs.existsSync(alt)) return false;
  res.setHeader("Content-Type", type);
  res.setHeader("Content-Encoding", enc);
  res.setHeader("Vary", "Accept-Encoding");
  if (cache) res.setHeader("Cache-Control", cache);
  res.sendFile(alt);
  return true;
}

/** Middleware for a static folder: compressed copies for files that have one, else next(). */
export function precompressed(root: string, cache?: string) {
  const base = path.resolve(root);
  return (req: Request, res: Response, next: NextFunction) => {
    if (req.method !== "GET" && req.method !== "HEAD") return next();
    let rel: string;
    try { rel = decodeURIComponent(req.path); } catch { return next(); }
    const file = path.resolve(base, "." + rel);
    if (!file.startsWith(base + path.sep)) return next(); // never outside the build folder
    if (!sendPrecompressed(req, res, file, cache)) next();
  };
}
