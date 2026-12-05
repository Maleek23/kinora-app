/**
 * The community API (server/features/community/routes.ts), typed for the app.
 * Only what someone taps Post on is uploaded; the server strips metadata.
 */

import { API_BASE } from "@/lib/native/platform";

/** Image paths from the API, as a URL an <img> can load (in the iPhone app, from the server). */
export const mediaUrl = (path: string) => (path.startsWith("/") ? `${API_BASE}${path}` : path);

export interface Author { handle: string | null; displayName: string | null; avatarUrl: string | null }
export interface CPost {
  id: string; caption: string; look: string | null; lookName: string | null; recipe: string | null;
  after: string; before: string | null; width: number; height: number; createdAt: number;
  likes: number; liked: boolean; status: "live" | "hidden" | "removed"; mine: boolean; author?: Author;
}
export interface MyProfile {
  profile: { handle: string; displayName: string | null; location: string | null; tiktok: string | null; guidelinesAt: number | null; banned: boolean } | null;
  public: { bio: string | null; website: string | null; instagram: string | null; avatarUrl: string | null };
  private: { email: string; phone: string | null };
  posts: number;
}
export interface PublicProfile {
  handle: string; displayName: string | null; location: string | null; tiktok: string | null; joined: number;
  bio: string | null; website: string | null; instagram: string | null; avatarUrl: string | null;
  mine: boolean; posts: CPost[]; count: number; blocked?: boolean;
  followers: number; following: number; followed: boolean; followsYou: boolean;
}
export interface Person { handle: string; displayName: string | null; avatarUrl: string | null }
export interface Note {
  id: string; kind: "like" | "follow"; at: number; read: boolean;
  actor: Author & { followed: boolean }; post: { id: string; after: string } | null;
}
export type FeedTab = "foryou" | "following";

async function call<T>(path: string, init?: RequestInit & { json?: unknown }): Promise<T> {
  const r = await fetch(path, {
    credentials: "include",
    ...init,
    headers: init?.json !== undefined ? { "Content-Type": "application/json", ...(init?.headers ?? {}) } : init?.headers,
    body: init?.json !== undefined ? JSON.stringify(init.json) : init?.body,
  });
  const body = await r.json().catch(() => ({}));
  if (!r.ok) { const e = new Error((body as { error?: string }).error || `Request failed (${r.status})`) as Error & { status?: number; code?: string; field?: string }; e.status = r.status; e.code = (body as { code?: string }).code; e.field = (body as { field?: string }).field; throw e; }
  return body as T;
}

export const community = {
  feed: (sort: "new" | "top", before?: number, tab: FeedTab = "foryou") => call<{ posts: CPost[] }>(`/api/community/feed?sort=${sort}${tab === "following" ? "&tab=following" : ""}${before ? `&before=${before}` : ""}`),
  post1: (id: string) => call<{ post: CPost }>(`/api/community/posts/${encodeURIComponent(id)}`),
  follow: (handle: string, on = true) => call<{ following: boolean; followers: number }>(`/api/community/follow/${encodeURIComponent(handle)}`, { method: "POST", json: { on } }),
  people: (handle: string, list: "followers" | "following") => call<{ people: Person[] }>(`/api/community/u/${encodeURIComponent(handle)}/${list}`),
  notes: () => call<{ items: Note[]; unread: number }>("/api/community/notifications"),
  readNotes: () => call<{ ok: true }>("/api/community/notifications/read", { method: "POST", json: {} }),
  profile: (handle: string) => call<PublicProfile>(`/api/community/u/${encodeURIComponent(handle)}`),
  me: () => call<MyProfile>("/api/community/me"),
  saveMe: (patch: Record<string, string | null>) => call<{ ok: true; handle: string }>("/api/community/me", { method: "PATCH", json: patch }),
  acceptGuidelines: () => call<{ ok: true }>("/api/community/guidelines", { method: "POST", json: {} }),
  like: (id: string) => call<{ liked: boolean; likes: number }>(`/api/community/posts/${id}/like`, { method: "POST", json: {} }),
  report: (id: string, reason: string) => call<{ ok: true; hidden: boolean }>(`/api/community/posts/${id}/report`, { method: "POST", json: { reason } }),
  block: (handle: string, on = true) => call<{ ok: true }>(`/api/community/block/${encodeURIComponent(handle)}`, { method: "POST", json: { on } }),
  remove: (id: string) => call<{ ok: true }>(`/api/community/posts/${id}`, { method: "DELETE" }),
  post: (f: { after: Blob; before?: Blob | null; caption: string; look?: string | null; lookName?: string | null; recipe?: string | null }) => {
    const fd = new FormData();
    fd.append("after", f.after, "after.jpg");
    if (f.before) fd.append("before", f.before, "before.jpg");
    fd.append("caption", f.caption);
    if (f.look) fd.append("look", f.look);
    if (f.lookName) fd.append("lookName", f.lookName);
    if (f.recipe) fd.append("recipe", f.recipe);
    return call<{ post: CPost }>("/api/community/posts", { method: "POST", body: fd });
  },
};

export const REPORT_REASONS: [string, string][] = [
  ["spam", "Spam or scam"], ["nudity", "Nudity or sexual content"], ["violence", "Violence or gore"],
  ["hate", "Hate or harassment"], ["harassment", "Bullying or a private person"], ["copyright", "Not theirs (copyright)"], ["other", "Something else"],
];

/** "Use this look": a recipe opens the exact edit; a Kinora look opens it on your latest photo. */
export const useLookHref = (p: Pick<CPost, "recipe" | "look">) =>
  p.recipe ? `/r/${encodeURIComponent(p.recipe)}` : p.look ? `/lab?apply=${encodeURIComponent(`k:${p.look}`)}` : null;

export const ago = (t: number) => {
  const s = Math.max(1, Math.round((Date.now() - t) / 1000));
  if (s < 60) return "now"; if (s < 3600) return `${Math.floor(s / 60)}m`; if (s < 86400) return `${Math.floor(s / 3600)}h`;
  if (s < 604800) return `${Math.floor(s / 86400)}d`;
  return new Date(t).toLocaleDateString(undefined, { day: "numeric", month: "short" });
};

/** Downscale an image blob to a JPEG at most `edge` px (keeps uploads small; the server strips metadata anyway). */
export async function toJpeg(blob: Blob, edge: number, quality = 0.9): Promise<Blob> {
  const bmp = await createImageBitmap(blob, { imageOrientation: "from-image" } as ImageBitmapOptions);
  const k = Math.min(1, edge / Math.max(bmp.width, bmp.height));
  const c = document.createElement("canvas"); c.width = Math.round(bmp.width * k); c.height = Math.round(bmp.height * k);
  c.getContext("2d")!.drawImage(bmp, 0, 0, c.width, c.height); bmp.close?.();
  return new Promise((res, rej) => c.toBlob((b) => (b ? res(b) : rej(new Error("The image couldn't be prepared."))), "image/jpeg", quality));
}
