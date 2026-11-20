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
  /** Frames you added to it. */
  myFrames?: number;
  /** Developed and you haven't opened it since. */
  unseen?: boolean;
}
export interface RollPerson { id: number; name: string | null; handle: string | null; avatarUrl: string | null; frames: number; host: boolean; me: boolean }
export interface RollFrameDto {
  id: string; by: number; mine: boolean; width: number; height: number; createdAt: number;
  /** The full frame (2048 px): for saving, sharing and Develop. */
  url: string;
  /** The grid's small copy (480 px), about a tenth of the bytes. */
  thumb?: string;
}
export interface RollDetail extends RollSummary { code: string; people: RollPerson[]; mine: number; frames: RollFrameDto[] }
/** Someone from an earlier roll started this one and asked you to it ("roll again with the same people"). */
export interface RollAgainInvite {
  id: string; name: string; look: string; size: number; exposed: number; members: number; when: number | null;
  from: string | null; by: string | null; createdAt: number;
}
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
  list: () => call<{ rolls: RollSummary[]; invites?: RollAgainInvite[]; hostLimit: number }>("/api/rolls"),
  again: (id: string, r: { name: string; size: number; developAt: number | null }) => call<RollSummary & { code: string; invited: number }>(`/api/rolls/${encodeURIComponent(id)}/again`, { method: "POST", json: r }),
  accept: (id: string) => call<RollSummary>(`/api/rolls/${encodeURIComponent(id)}/accept`, { method: "POST", json: {} }),
  decline: (id: string) => call<{ ok: true }>(`/api/rolls/${encodeURIComponent(id)}/decline`, { method: "POST", json: {} }),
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

export interface HomeRollCard { id: string; kind: "invite" | "developed" | "nudge"; title: string; sub: string; href: string; lcd: [string, string] }

/**
 * Home's roll cards, at most `max`: rolls that developed and you haven't
 * opened (newest first), then rolls you joined but haven't shot on yet that
 * still have room (developing soonest first).
 */
export function homeRollCards(rolls: RollSummary[], now = Date.now(), max = 3, invites: RollAgainInvite[] = []): HomeRollCard[] {
  // Invites to the next roll with the same people come first: they're the reason to come back together.
  const asked = [...invites].sort((a, b) => b.createdAt - a.createdAt).map((r): HomeRollCard => ({
    id: r.id, kind: "invite", href: `/rolls?invite=${r.id}`, lcd: ["NEW", "ROLL"],
    title: `${r.by || "A friend"} started ${r.name}`,
    sub: `${r.from ? `Same people as ${r.from}` : "Your group"} · ${r.when ? `develops in ${countdown(Math.max(0, r.when - now))}` : "develops when the host says"} · Join`,
  }));
  const developed = rolls.filter((r) => r.developed && r.unseen)
    .sort((a, b) => (b.developedAt ?? b.when ?? 0) - (a.developedAt ?? a.when ?? 0))
    .map((r): HomeRollCard => ({
      id: r.id, kind: "developed", href: `/rolls/${r.id}`, lcd: ["NEW", "ROLL"],
      title: `${r.name} developed`,
      sub: `${r.exposed} frame${r.exposed === 1 ? "" : "s"} by ${r.members} ${r.members === 1 ? "person" : "people"} · See the roll`,
    }));
  const nudges = rolls.filter((r) => !r.developed && (r.myFrames ?? 0) === 0 && r.exposed < r.size)
    .sort((a, b) => (a.when ?? Infinity) - (b.when ?? Infinity))
    .map((r): HomeRollCard => {
      const left = r.size - r.exposed;
      return {
        id: r.id, kind: "nudge", href: `/rolls/${r.id}`, lcd: [String(left).padStart(2, "0"), "LEFT"],
        title: `You haven't shot on ${r.name} yet`,
        sub: `${left} frame${left === 1 ? "" : "s"} left · ${r.when ? `develops in ${countdown(Math.max(0, r.when - now))}` : "develops when the host says"}`,
      };
    });
  return [...asked, ...developed, ...nudges].slice(0, max);
}

/** The next roll's name: "Lagos weekend" -> "Lagos weekend 2", "Lagos weekend 2" -> "Lagos weekend 3" (matches the server). */
export function nextRollName(name: string): string {
  const m = /^(.*?)\s+(\d{1,3})$/.exec(name.trim());
  return (m ? `${m[1]} ${Number(m[2]) + 1}` : `${name.trim()} 2`).slice(0, 40);
}
