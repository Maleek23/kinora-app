import express, { type Request, Response, NextFunction } from "express";
import { registerRoutes } from "./api/routes";
import { setupVite, serveStatic, log } from "./vite";
import { supportEmail } from "./utils/site";
import { readFileSync } from "node:fs";

const app = express();
// Keep the raw bytes for the Stripe webhook: its signature is over the exact body Stripe sent.
app.use(express.json({
  limit: '50mb',
  verify: (req, _res, buf) => {
    if ((req as Request).originalUrl?.startsWith('/api/stripe-webhook')) (req as Request & { rawBody?: Buffer }).rawBody = buf;
  },
}));
app.use(express.urlencoded({ extended: false, limit: '50mb' }));

// Health check for the host (Render healthCheckPath, Docker HEALTHCHECK, uptime
// monitors). Cheap on purpose: no database round trip, so a slow database
// doesn't make the host restart a healthy web process.
const startedAt = Date.now();
// server/index.ts in development and dist/index.js in production both sit one level below package.json.
const version = (() => {
  try { return JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8")).version as string; }
  catch { return process.env.npm_package_version || "unknown"; }
})();
app.get("/api/health", (_req, res) => {
  res.set("Cache-Control", "no-store").json({
    ok: true,
    version,
    commit: (process.env.RENDER_GIT_COMMIT || process.env.GIT_SHA || "").slice(0, 7) || null,
    storage: process.env.DATABASE_URL ? "postgres" : "local",
    uptimeSeconds: Math.round((Date.now() - startedAt) / 1000),
  });
});

// Public, non-secret settings the client reads at runtime.
app.get("/api/public-config", (_req, res) => {
  res.set("Cache-Control", "public, max-age=300").json({ supportEmail: supportEmail() });
});

app.use((req, res, next) => {
  const start = Date.now();
  const path = req.path;
  let capturedJsonResponse: Record<string, any> | undefined = undefined;

  const originalResJson = res.json;
  res.json = function (bodyJson, ...args) {
    capturedJsonResponse = bodyJson;
    return originalResJson.apply(res, [bodyJson, ...args]);
  };

  res.on("finish", () => {
    const duration = Date.now() - start;
    if (path.startsWith("/api")) {
      let logLine = `${req.method} ${path} ${res.statusCode} in ${duration}ms`;
      if (capturedJsonResponse) {
        logLine += ` :: ${JSON.stringify(capturedJsonResponse)}`;
      }

      if (logLine.length > 80) {
        logLine = logLine.slice(0, 79) + "…";
      }

      log(logLine);
    }
  });

  next();
});

(async () => {
  const server = await registerRoutes(app);

  app.use((err: any, _req: Request, res: Response, _next: NextFunction) => {
    const status = err.status || err.statusCode || 500;
    const message = err.message || "Internal Server Error";

    res.status(status).json({ message });
    throw err;
  });

  // importantly only setup vite in development and after
  // setting up all the other routes so the catch-all route
  // doesn't interfere with the other routes
  if (app.get("env") === "development") {
    await setupVite(app, server);
  } else {
    serveStatic(app);
  }

  // ALWAYS serve the app on the port specified in the environment variable PORT
  // Other ports are firewalled. Default to 5000 if not specified.
  // this serves both the API and the client.
  // It is the only port that is not firewalled.
  const port = parseInt(process.env.PORT || '5000', 10);
  server.listen({
    port,
    host: "0.0.0.0",
    // SO_REUSEPORT is not implemented on Windows: Node throws ENOTSUP
    // (errno -4049) and the process dies before it can listen, which made the
    // server unbootable on any Windows machine. Request it only where the OS
    // actually supports it; Replit/Linux behaviour is unchanged.
    ...(process.platform === "win32" ? {} : { reusePort: true }),
  }, () => {
    log(`serving on port ${port}`);
  });
})();
