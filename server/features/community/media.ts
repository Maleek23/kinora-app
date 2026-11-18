import fs from "node:fs";
import path from "node:path";
import { sql } from "drizzle-orm";
import { db } from "../../core/db";
import { r2Config, type R2Config } from "../commerce/r2";
import { signRequest } from "../../utils/sigv4";

/**
 * Community images (only what someone chose to post). Cloudflare R2 when the
 * R2_* settings are set (under community/), else the database (base64 text,
 * fine for a small community), else files under DATA_DIR (development).
 * Keys are random and unguessable.
 */

export interface MediaStore {
  put(key: string, data: Buffer, type: string): Promise<void>;
  get(key: string): Promise<{ data: Buffer; type: string } | null>;
  remove(key: string): Promise<void>;
  readonly kind: "r2" | "db" | "disk";
}

const KEY = /^[a-z0-9]{8,64}\.(jpg|png|webp)$/;
export const validKey = (k: string) => KEY.test(k);

class R2Media implements MediaStore {
  readonly kind = "r2" as const;
  constructor(private c: R2Config) {}
  private url(key: string) { return `${this.c.endpoint}/${encodeURIComponent(this.c.bucket)}/community/${encodeURIComponent(key)}`; }
  async put(key: string, data: Buffer, type: string) {
    const url = this.url(key);
    const headers = signRequest(this.c, { method: "PUT", url, headers: { "content-type": type }, payloadHash: "UNSIGNED-PAYLOAD" });
    const r = await fetch(url, { method: "PUT", headers, body: new Uint8Array(data) });
    if (!r.ok) throw new Error(`R2 upload failed (${r.status}).`);
  }
  async get(key: string) {
    const url = this.url(key);
    const r = await fetch(url, { headers: signRequest(this.c, { method: "GET", url, payloadHash: "UNSIGNED-PAYLOAD" }) });
    if (r.status === 404) return null;
    if (!r.ok) throw new Error(`R2 read failed (${r.status}).`);
    return { data: Buffer.from(await r.arrayBuffer()), type: r.headers.get("content-type") || "image/jpeg" };
  }
  async remove(key: string) {
    const url = this.url(key);
    await fetch(url, { method: "DELETE", headers: signRequest(this.c, { method: "DELETE", url, payloadHash: "UNSIGNED-PAYLOAD" }) }).catch(() => undefined);
  }
}

class DbMedia implements MediaStore {
  readonly kind = "db" as const;
  private ready: Promise<void> | null = null;
  private ensure() { return (this.ready ??= db.execute(sql`CREATE TABLE IF NOT EXISTS community_media (key text PRIMARY KEY, type text NOT NULL, data text NOT NULL, created_at timestamp NOT NULL DEFAULT now())`).then(() => undefined)); }
  async put(key: string, data: Buffer, type: string) { await this.ensure(); await db.execute(sql`INSERT INTO community_media (key, type, data) VALUES (${key}, ${type}, ${data.toString("base64")}) ON CONFLICT (key) DO NOTHING`); }
  async get(key: string) {
    await this.ensure();
    const res = await db.execute(sql`SELECT type, data FROM community_media WHERE key = ${key}`);
    const rows = (res as unknown as { rows?: Record<string, unknown>[] }).rows ?? (res as unknown as Record<string, unknown>[]);
    const x = rows[0]; if (!x) return null;
    return { data: Buffer.from(String(x.data), "base64"), type: String(x.type) };
  }
  async remove(key: string) { await this.ensure(); await db.execute(sql`DELETE FROM community_media WHERE key = ${key}`); }
}

class DiskMedia implements MediaStore {
  readonly kind = "disk" as const;
  private dir = path.join(process.env.DATA_DIR || path.join(process.cwd(), "data"), "community-media");
  async put(key: string, data: Buffer) { fs.mkdirSync(this.dir, { recursive: true }); fs.writeFileSync(path.join(this.dir, key), data); }
  async get(key: string) {
    const f = path.join(this.dir, key);
    if (!fs.existsSync(f)) return null;
    return { data: fs.readFileSync(f), type: key.endsWith(".png") ? "image/png" : key.endsWith(".webp") ? "image/webp" : "image/jpeg" };
  }
  async remove(key: string) { try { fs.unlinkSync(path.join(this.dir, key)); } catch { /* already gone */ } }
}

let store: MediaStore | null = null;
export function media(): MediaStore {
  if (store) return store;
  const r2 = r2Config();
  store = r2 ? new R2Media(r2) : db ? new DbMedia() : new DiskMedia();
  return store;
}
