import { presignUrl, type SigV4Credentials } from "../../utils/sigv4";

/**
 * Pack zips on Cloudflare R2 (S3-compatible, no egress fees).
 *
 * When all four values are set, /api/downloads/:product/:file still checks
 * that the account owns the pack, then redirects to a presigned GET link that
 * works for R2_URL_TTL seconds (default 600, kept between 300 and 900). The
 * bucket stays private (R2_PUBLIC=false): nobody can list it or fetch a zip
 * without a fresh link from the server.
 *
 *   R2_ACCOUNT_ID         Cloudflare account id (the hex string in the dashboard URL)
 *   R2_ACCESS_KEY_ID      R2 API token: Access Key ID ("Object Read & Write" on this bucket)
 *   R2_SECRET_ACCESS_KEY  R2 API token: Secret Access Key
 *   R2_BUCKET             e.g. kinora-packs
 *   R2_PREFIX             optional folder in the bucket (default "packs/")
 *   R2_URL_TTL            optional link lifetime in seconds (default 600)
 *   R2_PUBLIC             leave false; true is refused (packs are paid files)
 *
 * Unset: downloads stream from PACKS_DIR on the server's disk, as before.
 * Upload the zips with `npm run packs:upload`.
 */

export interface R2Config extends SigV4Credentials {
  accountId: string;
  bucket: string;
  prefix: string;
  endpoint: string;
}

export function r2Config(env: NodeJS.ProcessEnv = process.env): R2Config | null {
  const accountId = env.R2_ACCOUNT_ID?.trim(), accessKeyId = env.R2_ACCESS_KEY_ID?.trim(), secretAccessKey = env.R2_SECRET_ACCESS_KEY?.trim(), bucket = env.R2_BUCKET?.trim();
  if (!accountId || !accessKeyId || !secretAccessKey || !bucket) return null;
  if (env.R2_PUBLIC?.trim().toLowerCase() === "true") {
    console.warn("[r2] R2_PUBLIC=true is ignored: packs are paid files, so links are always signed and short-lived.");
  }
  let prefix = env.R2_PREFIX ?? "packs/";
  if (prefix && !prefix.endsWith("/")) prefix += "/";
  prefix = prefix.replace(/^\/+/, "");
  const endpoint = env.R2_ENDPOINT?.trim().replace(/\/+$/, "") || `https://${accountId}.r2.cloudflarestorage.com`;
  return { accountId, accessKeyId, secretAccessKey, bucket, prefix, endpoint, region: "auto", service: "s3" };
}

export const r2Configured = () => r2Config() !== null;

/** Link lifetime: 5 to 15 minutes, default 10. */
export function r2Ttl(env: NodeJS.ProcessEnv = process.env): number {
  const v = Number.parseInt(env.R2_URL_TTL ?? "", 10);
  return Number.isFinite(v) ? Math.min(900, Math.max(300, v)) : 600;
}

/** https://<account>.r2.cloudflarestorage.com/<bucket>/<prefix><file> (path-style, which R2 supports). */
export function objectUrl(c: R2Config, file: string): string {
  const key = (c.prefix + file).split("/").map(encodeURIComponent).join("/");
  return `${c.endpoint}/${encodeURIComponent(c.bucket)}/${key}`;
}

/** A short-lived signed link to one pack zip, saved under its own file name. */
export function presignPackDownload(file: string, opts: { now?: Date; env?: NodeJS.ProcessEnv } = {}): string | null {
  const c = r2Config(opts.env);
  if (!c) return null;
  const safeName = file.replace(/[^A-Za-z0-9._-]/g, "_");
  return presignUrl(c, {
    url: objectUrl(c, file),
    expiresSeconds: r2Ttl(opts.env),
    now: opts.now,
    query: { "response-content-disposition": `attachment; filename="${safeName}"`, "response-content-type": "application/zip" },
  });
}
