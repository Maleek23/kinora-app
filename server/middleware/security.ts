import fs from "node:fs";
import path from "node:path";
import { createHash } from "node:crypto";
import express, { type Express, type Request, type Response, type NextFunction } from "express";
import helmet from "helmet";

/**
 * Security headers, request size limits and error answers.
 *
 * CSP: scripts only from this origin, plus the inline scripts in the built
 * index.html, allowed by their SHA-256 hashes (computed when the server starts,
 * so a rebuilt page never needs this file edited). Styles allow 'unsafe-inline'
 * because React and Radix set style attributes. Images, video and workers may
 * be blob:/data: because the Lab develops photos and videos in the browser.
 * In development Vite injects its own inline scripts, so the CSP is off there
 * and the other headers stay on.
 */

/** sha256 source expressions for every inline <script> (no src) in an HTML page. */
export function inlineScriptHashes(html: string): string[] {
  const out = new Set<string>();
  const re = /<script\b([^>]*)>([\s\S]*?)<\/script>/gi;
  for (let m; (m = re.exec(html)); ) {
    if (/\bsrc\s*=/.test(m[1])) continue;
    out.add(`'sha256-${createHash("sha256").update(m[2], "utf8").digest("base64")}'`);
  }
  return [...out];
}

export function cspDirectives(scriptHashes: string[]) {
  return {
    defaultSrc: ["'self'"],
    scriptSrc: ["'self'", ...scriptHashes],
    styleSrc: ["'self'", "'unsafe-inline'", "https://fonts.googleapis.com"],
    fontSrc: ["'self'", "data:", "https://fonts.gstatic.com"],
    // Trip maps: OpenFreeMap street tiles, labels and sprites (the area viewed, never photos)
    imgSrc: ["'self'", "data:", "blob:", "https://tiles.openfreemap.org"],
    mediaSrc: ["'self'", "data:", "blob:"],
    connectSrc: ["'self'", "data:", "blob:", "https://tiles.openfreemap.org"],
    workerSrc: ["'self'", "blob:"],
    objectSrc: ["'none'"],
    baseUri: ["'self'"],
    frameAncestors: ["'self'"],
    formAction: ["'self'"],
    // Not upgrade-insecure-requests: `npm start` on http://localhost must keep working.
    upgradeInsecureRequests: null,
  };
}

export function builtIndexHtml(): string | null {
  for (const p of [path.resolve(import.meta.dirname, "public", "index.html"), path.resolve(process.cwd(), "dist", "public", "index.html")]) {
    try { return fs.readFileSync(p, "utf8"); } catch { /* next */ }
  }
  return null;
}

export function installSecurityHeaders(app: Express, opts: { production: boolean }) {
  app.disable("x-powered-by");
  const html = opts.production ? builtIndexHtml() : null;
  app.use(helmet({
    contentSecurityPolicy: opts.production ? { useDefaults: false, directives: cspDirectives(html ? inlineScriptHashes(html) : []) } : false,
    // The Lab loads its own media only; COEP would block nothing useful and can break downloads.
    crossOriginEmbedderPolicy: false,
    // Stripe Checkout is a full-page redirect, not a popup, so same-origin is safe.
    crossOriginOpenerPolicy: { policy: "same-origin" },
    referrerPolicy: { policy: "strict-origin-when-cross-origin" },
    // HSTS only means something over HTTPS; browsers ignore it on http://localhost.
    strictTransportSecurity: process.env.NODE_ENV === "production" ? { maxAge: 15552000, includeSubDomains: false } : false,
  }));
  // The Shoot page uses the camera and microphone on this origin only.
  app.use((_req, res, next) => {
    res.setHeader("Permissions-Policy", "camera=(self), microphone=(self), geolocation=(), payment=(), usb=()");
    next();
  });
}

/**
 * JSON bodies: 1 MB by default. Routes that take a base64 photo, a .kinora
 * look with a custom LUT, or a downscaled feedback screenshot get more. File
 * uploads go through multer with their own caps.
 */
const LARGE_JSON = ["/api/analyze", "/api/preview", "/api/generate-lut", "/api/batch-preview", "/api/batch-download", "/api/looks", "/api/looks/sync"];
const MEDIUM_JSON = ["/api/feedback"];

export function installBodyParsers(app: Express) {
  const keepRaw = (req: Request, _res: Response, buf: Buffer) => {
    // The Stripe webhook's signature is over the exact bytes Stripe sent.
    if (req.originalUrl?.startsWith("/api/stripe-webhook")) (req as Request & { rawBody?: Buffer }).rawBody = buf;
  };
  const big = express.json({ limit: "50mb", verify: keepRaw });
  const medium = express.json({ limit: "3mb", verify: keepRaw });
  const small = express.json({ limit: "1mb", verify: keepRaw });
  app.use((req, res, next) => {
    const p = req.path;
    if (LARGE_JSON.some((x) => p === x)) return big(req, res, next);
    if (MEDIUM_JSON.some((x) => p === x)) return medium(req, res, next);
    return small(req, res, next);
  });
  app.use(express.urlencoded({ extended: false, limit: "100kb" }));
}

/** Errors: client mistakes (4xx) keep their message; server faults answer a generic one and are logged. */
export function errorHandler(err: any, _req: Request, res: Response, _next: NextFunction) {
  const status = Number(err?.status || err?.statusCode) || 500;
  if (status >= 500) console.error("[error]", err);
  if (res.headersSent) return;
  const message = status < 500 ? (err?.type === "entity.too.large" ? "That request is too large." : err?.message || "Bad request") : "Something went wrong on our side. Please try again.";
  res.status(status).json({ message, error: message });
}
