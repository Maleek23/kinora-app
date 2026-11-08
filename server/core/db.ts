import { drizzle as drizzleNeon } from "drizzle-orm/neon-http";
import { drizzle as drizzlePg, type NodePgDatabase } from "drizzle-orm/node-postgres";
import { neon } from "@neondatabase/serverless";
import pg from "pg";
import * as schema from "@shared/schema";

/**
 * One Drizzle client for whichever Postgres DATABASE_URL points at:
 *  - Neon (host ends in neon.tech): Neon's HTTP driver, as before.
 *  - Any other Postgres (Render, Docker, local): node-postgres over TCP.
 * Unset => null, and storage falls back to the local file/memory store.
 *
 * Render's internal connection strings don't use TLS; external ones (and most
 * hosted providers) do. PGSSLMODE=require (or ?sslmode=require in the URL)
 * turns TLS on for node-postgres.
 */
function makeDb() {
  const url = process.env.DATABASE_URL;
  if (!url) return null;
  let host = "";
  try { host = new URL(url).hostname; } catch { /* leave empty: use node-postgres */ }
  if (host.endsWith(".neon.tech")) return drizzleNeon(neon(url), { schema });
  const ssl = process.env.PGSSLMODE === "require" ? { rejectUnauthorized: false } : undefined;
  const pool = new pg.Pool({ connectionString: url, max: 10, ssl });
  return drizzlePg(pool, { schema });
}

// Both drivers share the query API storage uses; type it as one so calls stay checked.
export const db = makeDb() as NodePgDatabase<typeof schema>;
