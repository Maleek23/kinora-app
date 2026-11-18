/**
 * Shared rolls (server/features/rolls/routes.ts), typed for the app, plus the
 * small pure helpers the screens use (develop-time choices, countdowns).
 *
 * Friends join one roll through a link and add frames. Nobody sees a frame,
 * their own included, until the roll develops; then everyone gets every frame
 * through the roll's one look. Frames upload (only the ones you add to a roll);
 * the server resizes them and strips all metadata.
 */

export interface RollSummary {
  id: string; name: string; look: string; size: number; exposed: number; members: number;
  developAt: number | null; developedAt: number | null; developed: boolean; when: number | null;
  host: boolean; createdAt: number; code?: string;
}
export interface RollPerson { id: number; name: string | null; handle: string | null; avatarUrl: string | null; frames: number; host: boolean; me: boolean }
export interface RollFrameDto { id: string; by: number; mine: boolean; width: number; height: number; createdAt: number; url: string }
export interface RollDetail extends RollSummary { code: string; people: RollPerson[]; mine: number; frames: RollFrameDto[] }
export interface RollInvite {
  id: string; name: string; look: string; size: number; exposed: number; members: number; full: boolean;
  developed: boolean; when: number | null; host: { name: string | null; avatarUrl: string | null }; joined: boolean;
}

type ApiError = Error & { status?: number; code?: string; field?: string };
async function call<T>(path: string, init?: RequestInit & { json?: unknown }): Promise<T> {
  const r = await fetch(path, {
    credentials: "include",
    ...init,
    headers: init?.json !== undefined ? { "Content-Type": "application/json", ...(init?.headers ?? {}) } : init?.headers,
    body: init?.json !== undefined ? JSON.stringify(init.json) : init?.body,
  });
  const body = await r.json().catch(() => ({}));
  if (!r.ok) {
    const e = new Error((body as { error?: string }).error || `Request failed (${r.status})`) as ApiError;
    e.status = r.status; e.code = (body as { code?: string }).code; e.field = (body as { field?: string }).field;
    throw e;
  }
  return body as T;
}

export const rollsApi = {
  list: () => call<{ rolls: RollSummary[]; hostLimit: number }>("/api/rolls"),
  create: (r: { name: string; look: string; size: number; developAt: number | null }) => call<RollSummary & { code: string }>("/api/rolls", { method: "POST", json: r }),
  get: (id: string) => call<RollDetail>(`/api/rolls/${encodeURIComponent(id)}`),
  invite: (code: string) => call<RollInvite>(`/api/rolls/invite/${encodeURIComponent(code)}`),
  join: (code: string) => call<RollSummary>(`/api/rolls/invite/${encodeURIComponent(code)}/join`, { method: "POST", json: {} }),
  addFrames: (id: string, photos: Blob[]) => {
    const fd = new FormData();
    photos.forEach((p, i) => fd.append("photos", p, `frame-${i + 1}.jpg`));
    return call<{ added: number; skipped: number; full: boolean; exposed: number; size: number }>(`/api/rolls/${encodeURIComponent(id)}/frames`, { method: "POST", body: fd });
  },
  develop: (id: string) => call<RollSummary>(`/api/rolls/${encodeURIComponent(id)}/develop`, { method: "POST", json: {} }),
  leave: (id: string) => call<{ ok: true }>(`/api/rolls/${encodeURIComponent(id)}/leave`, { method: "POST", json: {} }),
  removePerson: (id: string, userId: number) => call<{ ok: true }>(`/api/rolls/${encodeURIComponent(id)}/members/${userId}`, { method: "DELETE" }),
  removeFrame: (id: string, frameId: string) => call<{ ok: true }>(`/api/rolls/${encodeURIComponent(id)}/frames/${encodeURIComponent(frameId)}`, { method: "DELETE" }),
  remove: (id: string) => call<{ ok: true }>(`/api/rolls/${encodeURIComponent(id)}`, { method: "DELETE" }),
};

export const ROLL_SIZES = [12, 24, 36] as const;
/** Frames go up at most this size (the server keeps them at 2048 px too). */
export const FRAME_UPLOAD_EDGE = 2048;
/** Photos sent per request; bigger picks go in several. */
export const UPLOAD_BATCH = 6;

export interface DevelopChoice { id: "tonight" | "morning" | "hour" | "host"; label: string; sub: string; at: number | null }

const hm = (d: Date) => d.toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" });

/**
 * When the roll can develop: tonight at 10 pm (if that's over an hour away),
 * tomorrow at 9 am (the "overnight" default), in an hour, or when the host says.
 */
export function developChoices(now: Date = new Date()): DevelopChoice[] {
  const tonight = new Date(now); tonight.setHours(22, 0, 0, 0);
  const morning = new Date(now); morning.setDate(morning.getDate() + 1); morning.setHours(9, 0, 0, 0);
  const out: DevelopChoice[] = [];
  if (tonight.getTime() - now.getTime() >= 3600_000) out.push({ id: "tonight", label: "Tonight", sub: hm(tonight), at: tonight.getTime() });
  out.push({ id: "morning", label: "Tomorrow morning", sub: hm(morning), at: morning.getTime() });
  out.push({ id: "hour", label: "In an hour", sub: hm(new Date(now.getTime() + 3600_000)), at: now.getTime() + 3600_000 });
  out.push({ id: "host", label: "When I say", sub: "You develop it", at: null });
  return out;
}

/** "3h 12m", "45m", "under a minute". */
export function countdown(ms: number): string {
  if (ms < 60_000) return "under a minute";
  const m = Math.floor(ms / 60_000), h = Math.floor(m / 60), d = Math.floor(h / 24);
  if (d >= 1) return `${d}d ${h % 24}h`;
  if (h >= 1) return `${h}h ${m % 60}m`;
  return `${m}m`;
}

/** The roll's status in one line, for lists and the roll screen. */
export function rollStatus(r: Pick<RollSummary, "developed" | "when" | "exposed" | "size">, now = Date.now()): string {
  if (r.developed) return "Developed";
  if (r.exposed >= r.size) return r.when ? `Full · develops in ${countdown(r.when - now)}` : "Full · waiting for the host to develop";
  if (r.when) return `Develops in ${countdown(Math.max(0, r.when - now))}`;
  return "Develops when the host says";
}

export const inviteUrl = (origin: string, code: string) => `${origin.replace(/\/+$/, "")}/rolls/join/${code}`;

/** Someone's label in a roll: their community name or handle, else "Friend 2" and so on (emails never show). */
export const personLabel = (p: Pick<RollPerson, "name" | "me">, i: number) => (p.me ? "You" : p.name || `Friend ${i + 1}`);
