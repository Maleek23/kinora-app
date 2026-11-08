import type { Express, Request } from "express";

/**
 * robots.txt and sitemap.xml. Sitemap URLs must be absolute, and Kinora's
 * final domain isn't chosen yet, so the origin comes from PUBLIC_URL when it is
 * set (e.g. PUBLIC_URL=https://kinora.app) and otherwise from the request.
 * Only public pages are listed; account and app-only pages are left out.
 */
export const PUBLIC_PAGES: { path: string; priority: string; changefreq: string }[] = [
  { path: "/", priority: "1.0", changefreq: "weekly" },
  { path: "/lab", priority: "0.9", changefreq: "weekly" },
  { path: "/looks", priority: "0.8", changefreq: "weekly" },
  { path: "/guides", priority: "0.8", changefreq: "monthly" },
  { path: "/technical", priority: "0.7", changefreq: "monthly" },
  { path: "/resources", priority: "0.5", changefreq: "monthly" },
  { path: "/resources/install-luts", priority: "0.5", changefreq: "monthly" },
  { path: "/resources/lut-formats", priority: "0.5", changefreq: "monthly" },
  { path: "/about", priority: "0.4", changefreq: "yearly" },
  { path: "/help", priority: "0.5", changefreq: "monthly" },
  { path: "/refunds", priority: "0.3", changefreq: "yearly" },
  { path: "/privacy", priority: "0.3", changefreq: "yearly" },
  { path: "/terms", priority: "0.3", changefreq: "yearly" },
];

const DISALLOW = ["/api/", "/admin", "/settings", "/auth", "/forgot-password", "/reset-password", "/studio", "/upgrade"];

export function siteOrigin(req: Request): string {
  const env = process.env.PUBLIC_URL?.trim().replace(/\/+$/, "");
  if (env && /^https?:\/\/[^/\s]+$/.test(env)) return env;
  const host = (req.get("host") || "localhost").replace(/[^A-Za-z0-9.:\-[\]]/g, "");
  return `${req.protocol}://${host}`;
}

export function registerSeoRoutes(app: Express) {
  app.get("/robots.txt", (req, res) => {
    const origin = siteOrigin(req);
    res.type("text/plain").set("Cache-Control", "public, max-age=3600").send(
      ["User-agent: *", "Allow: /", ...DISALLOW.map((p) => `Disallow: ${p}`), "", `Sitemap: ${origin}/sitemap.xml`, ""].join("\n"),
    );
  });

  app.get("/sitemap.xml", (req, res) => {
    const origin = siteOrigin(req);
    const urls = PUBLIC_PAGES.map((p) =>
      `  <url><loc>${origin}${p.path}</loc><changefreq>${p.changefreq}</changefreq><priority>${p.priority}</priority></url>`,
    ).join("\n");
    res.type("application/xml").set("Cache-Control", "public, max-age=3600").send(
      `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls}\n</urlset>\n`,
    );
  });
}
