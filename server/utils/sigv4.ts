import { createHash, createHmac } from "node:crypto";

/**
 * AWS Signature Version 4 for S3-compatible storage (Cloudflare R2), in about
 * a hundred lines instead of the AWS SDK. Two uses:
 *
 *  - presignUrl(): a short-lived GET link (query-string auth). The pack
 *    download route redirects buyers to one after its ownership check.
 *  - signRequest(): Authorization headers for a PUT/HEAD/GET, used by the
 *    upload script (scripts/packs/upload-r2.ts).
 *
 * Checked against the worked examples in the AWS S3 SigV4 docs
 * (server/test/r2.test.ts).
 */

export interface SigV4Credentials {
  accessKeyId: string;
  secretAccessKey: string;
  /** "auto" for R2, e.g. "us-east-1" for AWS. */
  region: string;
  service?: string; // default "s3"
}

const sha256hex = (data: string | Buffer) => createHash("sha256").update(data).digest("hex");
const hmac = (key: string | Buffer, data: string) => createHmac("sha256", key).update(data, "utf8").digest();

/** RFC 3986 encoding, as SigV4 wants it (encodeURIComponent leaves !'()* alone). */
export function rfc3986(s: string): string {
  return encodeURIComponent(s).replace(/[!'()*]/g, c => "%" + c.charCodeAt(0).toString(16).toUpperCase());
}

/** S3 canonical URI: each path segment encoded once, slashes kept. */
export function canonicalPath(path: string): string {
  return path.split("/").map(seg => rfc3986(decodeURIComponentSafe(seg))).join("/") || "/";
}
function decodeURIComponentSafe(s: string) {
  try { return decodeURIComponent(s); } catch { return s; }
}

function canonicalQuery(params: Record<string, string>): string {
  return Object.keys(params)
    .map(k => [rfc3986(k), rfc3986(params[k])] as const)
    .sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : a[1] < b[1] ? -1 : 1))
    .map(([k, v]) => `${k}=${v}`)
    .join("&");
}

/** 20130524T000000Z */
export function amzDate(d: Date): string {
  return d.toISOString().replace(/[-:]/g, "").replace(/\.\d{3}/, "");
}

function signingKey(c: SigV4Credentials, day: string): Buffer {
  const kDate = hmac("AWS4" + c.secretAccessKey, day);
  const kRegion = hmac(kDate, c.region);
  const kService = hmac(kRegion, c.service ?? "s3");
  return hmac(kService, "aws4_request");
}

function sign(c: SigV4Credentials, when: Date, canonicalRequest: string): { signature: string; scope: string } {
  const stamp = amzDate(when), day = stamp.slice(0, 8);
  const scope = `${day}/${c.region}/${c.service ?? "s3"}/aws4_request`;
  const stringToSign = ["AWS4-HMAC-SHA256", stamp, scope, sha256hex(canonicalRequest)].join("\n");
  return { signature: createHmac("sha256", signingKey(c, day)).update(stringToSign, "utf8").digest("hex"), scope };
}

export interface PresignOptions {
  method?: string; // default GET
  /** https://host/path, without a query string */
  url: string;
  expiresSeconds: number;
  /** Extra query parameters that are signed too (e.g. response-content-disposition). */
  query?: Record<string, string>;
  now?: Date;
}

/** A presigned URL (query-string authentication, UNSIGNED-PAYLOAD, only `host` signed). */
export function presignUrl(c: SigV4Credentials, o: PresignOptions): string {
  const u = new URL(o.url);
  const when = o.now ?? new Date();
  const stamp = amzDate(when);
  const scope = `${stamp.slice(0, 8)}/${c.region}/${c.service ?? "s3"}/aws4_request`;
  const params: Record<string, string> = {
    ...(o.query ?? {}),
    "X-Amz-Algorithm": "AWS4-HMAC-SHA256",
    "X-Amz-Credential": `${c.accessKeyId}/${scope}`,
    "X-Amz-Date": stamp,
    "X-Amz-Expires": String(Math.round(o.expiresSeconds)),
    "X-Amz-SignedHeaders": "host",
  };
  const path = canonicalPath(u.pathname);
  const q = canonicalQuery(params);
  const canonicalRequest = [(o.method ?? "GET").toUpperCase(), path, q, `host:${u.host}\n`, "host", "UNSIGNED-PAYLOAD"].join("\n");
  const { signature } = sign(c, when, canonicalRequest);
  return `${u.protocol}//${u.host}${path}?${q}&X-Amz-Signature=${signature}`;
}

export interface SignRequestOptions {
  method: string;
  url: string;
  headers?: Record<string, string>;
  /** Hex SHA-256 of the body, or "UNSIGNED-PAYLOAD" (default for streamed uploads). */
  payloadHash?: string;
  now?: Date;
}

/** Headers (Authorization, x-amz-date, x-amz-content-sha256, plus yours) for a header-signed request. */
export function signRequest(c: SigV4Credentials, o: SignRequestOptions): Record<string, string> {
  const u = new URL(o.url);
  const when = o.now ?? new Date();
  const payloadHash = o.payloadHash ?? "UNSIGNED-PAYLOAD";
  const headers: Record<string, string> = { ...(o.headers ?? {}), host: u.host, "x-amz-date": amzDate(when), "x-amz-content-sha256": payloadHash };
  const lower = Object.entries(headers).map(([k, v]) => [k.toLowerCase(), String(v).trim().replace(/\s+/g, " ")] as const).sort((a, b) => (a[0] < b[0] ? -1 : 1));
  const signedHeaders = lower.map(([k]) => k).join(";");
  const query: Record<string, string> = {};
  u.searchParams.forEach((v, k) => { query[k] = v; });
  const canonicalRequest = [o.method.toUpperCase(), canonicalPath(u.pathname), canonicalQuery(query), lower.map(([k, v]) => `${k}:${v}\n`).join(""), signedHeaders, payloadHash].join("\n");
  const { signature, scope } = sign(c, when, canonicalRequest);
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(headers)) if (k !== "host") out[k] = v;
  out.Authorization = `AWS4-HMAC-SHA256 Credential=${c.accessKeyId}/${scope}, SignedHeaders=${signedHeaders}, Signature=${signature}`;
  return out;
}

export { sha256hex };
