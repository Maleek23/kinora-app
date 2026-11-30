/**
 * Account sync for looks and look preferences.
 *
 * The device is the source of truth for photos and clips; a look is one small
 * .kinora file, so it can travel. Every local edit sets a device-clock
 * `clientUpdatedAt` (last writer wins) and a `dirty` flag. A sync pushes the
 * dirty rows in batches, pulls everything after the server cursor, applies the
 * winners locally, and only then moves the cursor. A failed download leaves the
 * cursor alone, so the next sync retries instead of skipping a look.
 *
 * Nothing here runs unless someone is signed in. Signed out, looks stay on the
 * device exactly as before.
 */
import { useEffect, useState } from "react";
import { API_BASE } from "@/lib/native/platform";
import type { LookPrefsInput, LookSyncChange } from "@shared/schema";
import { LIBRARY_LOCAL_EVENT, library, type SavedLook } from "./gallery";
import { PREFS_LOCAL_EVENT, prefs, readPrefs, type LookPrefs } from "./looklib";
import { readKinora, writeKinora } from "./lookfile";

const CURSOR_PREFIX = "kinora.looks.cursor.";
const MAX_BATCH = 10;
/** Keep a request under the server's 50 MB JSON cap even with custom LUTs. */
const MAX_BATCH_BYTES = 40_000_000;
/** Mirrors the server's thumbnail/preference caps. Oversized extras are left local, not fatal. */
const THUMB_MAX = 400_000;
const FILE_MAX = 9_000_000;
const ID_RE = /^[A-Za-z0-9._:-]{1,120}$/;
const PREFS_MAX = 500;
const CATEGORY_MAX = 100;

export type LookSyncState = "idle" | "syncing" | "synced" | "offline" | "error";
export interface LookSyncStatus {
  state: LookSyncState;
  pending: number;
  at?: number;
  message?: string;
}

export interface LookMeta {
  localId: string;
  name: string;
  category: string | null;
  origin: string | null;
  thumb: string | null;
  refThumbs: string[] | null;
  contentHash: string;
  version: number;
  clientUpdatedAt: number;
  createdAt: number;
  updatedAt: number;
  deletedAt: number | null;
}

type ServerPrefs = LookPrefs & { updatedAt: number };
interface SyncResponse {
  looks: LookMeta[];
  prefs: ServerPrefs | null;
  serverTime: number;
  rejected: { localId: string; reason: string }[];
}

class SyncError extends Error {
  constructor(message: string, readonly auth = false) { super(message); }
}

export const cursorKey = (userId: number) => `${CURSOR_PREFIX}${userId}`;

function readCursor(userId: number): number {
  try {
    const n = Number(localStorage.getItem(cursorKey(userId)) || 0);
    return Number.isFinite(n) && n >= 0 ? n : 0;
  } catch { return 0; }
}
function writeCursor(userId: number, at: number) {
  try { localStorage.setItem(cursorKey(userId), String(at)); } catch { /* per visit */ }
}

// ---------------------------------------------------------------- status store

let currentStatus: LookSyncStatus = { state: "idle", pending: 0 };
const listeners = new Set<(s: LookSyncStatus) => void>();
function publish(next: Partial<LookSyncStatus>) {
  currentStatus = { ...currentStatus, ...next };
  for (const fn of listeners) fn(currentStatus);
}
export const getLookSyncStatus = () => currentStatus;
export function subscribeLookSync(fn: (s: LookSyncStatus) => void) {
  listeners.add(fn);
  return () => { listeners.delete(fn); };
}

// ---------------------------------------------------------------- wire helpers

/** The wire change for a local row. A tombstone doesn't need to send the file again. */
export function lookChange(look: SavedLook): LookSyncChange {
  if (!ID_RE.test(look.id)) throw new Error("This look's id can't be synced.");
  const clientUpdatedAt = look.clientUpdatedAt ?? look.updatedAt ?? look.created;
  if (look.deletedAt) {
    return { localId: look.id, clientUpdatedAt, deletedAt: look.deletedAt };
  }
  const file = writeKinora({
    name: look.name,
    params: look.params,
    custom: look.custom ?? null,
    category: look.category,
    origin: look.origin,
    created: look.created,
  });
  if (file.length > FILE_MAX) throw new Error("This look is too large to sync.");
  const thumb = look.thumb && look.thumb.length <= THUMB_MAX ? look.thumb : undefined;
  const refThumbs = look.refThumbs?.filter((t) => t.length <= THUMB_MAX).slice(0, 5);
  return {
    localId: look.id,
    file,
    ...(thumb ? { thumb } : {}),
    ...(refThumbs?.length ? { refThumbs } : {}),
    clientUpdatedAt,
  };
}

/** Split a push into requests the server accepts (10 changes, under 40 MB). */
export function batchChanges(changes: LookSyncChange[], max = MAX_BATCH, maxBytes = MAX_BATCH_BYTES): LookSyncChange[][] {
  const batches: LookSyncChange[][] = [];
  let batch: LookSyncChange[] = [];
  let bytes = 0;
  for (const change of changes) {
    const size = JSON.stringify(change).length;
    if (batch.length && (batch.length >= max || bytes + size > maxBytes)) {
      batches.push(batch);
      batch = [];
      bytes = 0;
    }
    batch.push(change);
    bytes += size;
  }
  if (batch.length) batches.push(batch);
  return batches;
}

/** The server already has exactly this edit (same device clock and deletion state). */
export function isOwnEcho(local: SavedLook | null, meta: LookMeta): boolean {
  if (!local || local.dirty !== true) return false;
  const at = local.clientUpdatedAt ?? local.updatedAt ?? local.created;
  return at === meta.clientUpdatedAt && !!local.deletedAt === !!meta.deletedAt;
}

/** Should a pulled row replace the local row? A newer local edit stays queued. */
export function shouldApplyRemote(local: SavedLook | null, meta: LookMeta): boolean {
  if (!local) return true;
  if (isOwnEcho(local, meta)) return false;
  const at = local.clientUpdatedAt ?? local.updatedAt ?? local.created;
  if (local.dirty) return meta.clientUpdatedAt >= at;
  return (local.serverUpdatedAt ?? 0) < meta.updatedAt
    || local.remoteHash !== meta.contentHash
    || !!local.deletedAt !== !!meta.deletedAt;
}

/** Apply the account's preferences only when they are newer than this device's. */
export function prefsWin(local: LookPrefs, remote: ServerPrefs | null): remote is ServerPrefs {
  if (!remote || typeof remote.updatedAt !== "number") return false;
  return local.updatedAt == null || remote.updatedAt > local.updatedAt;
}

// ---------------------------------------------------------------- network

async function postSync(body: unknown): Promise<SyncResponse> {
  const res = await fetch(`${API_BASE}/api/looks/sync`, {
    method: "POST",
    credentials: "include",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  if (res.status === 401) throw new SyncError("Sign in to sync your looks.", true);
  if (!res.ok) {
    const text = (await res.text().catch(() => "")).trim();
    let message = `Look sync failed (${res.status}).`;
    try {
      const body = JSON.parse(text) as { error?: unknown };
      if (typeof body?.error === "string" && body.error) message = body.error;
    } catch {
      if (text && text.length <= 200) message = text;
    }
    throw new SyncError(message);
  }
  try {
    return await res.json() as SyncResponse;
  } catch {
    throw new SyncError("The look service is unavailable. Try again in a moment.");
  }
}

async function fetchLookFile(localId: string): Promise<string | null> {
  const res = await fetch(`${API_BASE}/api/looks/${encodeURIComponent(localId)}/file`, { credentials: "include" });
  if (res.status === 404) return null; // deleted between the list and the download
  if (res.status === 401) throw new SyncError("Sign in to sync your looks.", true);
  if (!res.ok) throw new SyncError(`Could not download a look (${res.status}).`);
  return await res.text();
}

// ---------------------------------------------------------------- apply

/** Apply one pulled row. Returns true when the local shelf changed. */
async function applyMeta(userId: number, meta: LookMeta): Promise<boolean> {
  const local = await library.get(meta.localId);
  if (local && local.ownerId != null && local.ownerId !== userId) return false;
  if (!shouldApplyRemote(local, meta)) {
    if (isOwnEcho(local, meta)) {
      await library.markSynced(meta.localId, meta.updatedAt, meta.contentHash, userId, meta.clientUpdatedAt, meta.deletedAt);
      return false;
    }
    return false;
  }

  const guard = (current: SavedLook | null) =>
    (!current || current.ownerId == null || current.ownerId === userId) && shouldApplyRemote(current, meta);

  if (meta.deletedAt) {
    if (!local) return false;
    return await library.putRemote({
      ...local,
      deletedAt: meta.deletedAt,
      updatedAt: meta.updatedAt,
      serverUpdatedAt: meta.updatedAt,
      clientUpdatedAt: meta.clientUpdatedAt,
      remoteHash: meta.contentHash,
      ownerId: userId,
      thumb: meta.thumb ?? local.thumb,
      refThumbs: meta.refThumbs ?? local.refThumbs,
      dirty: false,
    }, guard);
  }

  const text = await fetchLookFile(meta.localId);
  if (text == null) return false;
  const { look } = readKinora(text);
  const origin = meta.origin === "looklab" || meta.origin === "develop" || meta.origin === "copy" ? meta.origin : look.origin;
  const next: SavedLook = {
    ...look,
    id: meta.localId,
    name: meta.name || look.name,
    category: meta.category ?? look.category,
    origin,
    created: meta.createdAt || look.created,
    updatedAt: meta.updatedAt,
    serverUpdatedAt: meta.updatedAt,
    clientUpdatedAt: meta.clientUpdatedAt,
    remoteHash: meta.contentHash,
    ownerId: userId,
    thumb: meta.thumb ?? local?.thumb ?? look.thumb,
    refThumbs: meta.refThumbs ?? local?.refThumbs ?? look.refThumbs,
    dirty: false,
  };
  delete next.deletedAt;
  return await library.putRemote(next, guard);
}

// ---------------------------------------------------------------- sync

let inFlight: Promise<LookSyncStatus> | null = null;
let queuedUser: number | null = null;
let debounce: ReturnType<typeof setTimeout> | null = null;
let activeUser: number | null = null;

async function runSync(userId: number): Promise<LookSyncStatus> {
  if (activeUser !== userId) return currentStatus;
  library.setAccount(userId);
  prefs.setAccount(userId);
  const startPending = await library.pending(userId);
  if (activeUser !== userId) return currentStatus;
  publish({ state: "syncing", pending: startPending, message: undefined });

  if (typeof navigator !== "undefined" && navigator.onLine === false) {
    publish({ state: "offline", pending: startPending });
    return currentStatus;
  }

  let changed = false;
  let rejection: string | null = null;
  try {
    await library.claim(userId);
    if (activeUser !== userId) return currentStatus;
    const changes: LookSyncChange[] = [];
    for (const look of await library.dirty(userId)) {
      try { changes.push(lookChange(look)); }
      catch (error) {
        rejection ??= `${look.name}: ${error instanceof Error ? error.message : "could not be prepared."}`;
      }
    }
    const batches = batchChanges(changes);
    const localPrefs = readPrefs();
    const prefsBody: LookPrefsInput | undefined = localPrefs.updatedAt != null
      ? {
        hidden: localPrefs.hidden.filter((k) => k.length <= 200).slice(0, PREFS_MAX),
        favs: localPrefs.favs.filter((k) => k.length <= 200).slice(0, PREFS_MAX),
        categories: localPrefs.categories.filter((c) => c.length <= 80).slice(0, CATEGORY_MAX),
        updatedAt: localPrefs.updatedAt,
      }
      : undefined;

    const cursor = readCursor(userId);
    const pull = {
      cursor,
      since: cursor,
      serverTime: cursor,
      prefs: null as ServerPrefs | null,
    };
    const metas = new Map<string, LookMeta>();
    const rejected = new Map<string, string>();

    const send = async (body: unknown) => {
      const data = await postSync(body);
      for (const meta of data.looks) metas.set(meta.localId, meta);
      for (const no of data.rejected) rejected.set(no.localId, no.reason);
      if (data.prefs) pull.prefs = data.prefs;
      if (typeof data.serverTime === "number") {
        pull.serverTime = Math.max(pull.serverTime, data.serverTime);
        pull.since = Math.max(pull.since, data.serverTime);
      }
    };

    if (!batches.length) {
      await send({ since: pull.cursor || undefined, ...(prefsBody ? { prefs: prefsBody } : {}) });
    } else {
      for (let i = 0; i < batches.length; i++) {
        await send({
          ...(i === 0
            ? { since: pull.cursor || undefined, ...(prefsBody ? { prefs: prefsBody } : {}) }
            : { since: pull.since || undefined }),
          changes: batches[i],
        });
      }
    }

    if (activeUser !== userId) return currentStatus;
    for (const meta of metas.values()) {
      if (await applyMeta(userId, meta)) changed = true;
    }

    // A tombstone the server never had is already gone; a live look stays queued.
    for (const [localId, reason] of rejected) {
      const local = await library.get(localId);
      if (local?.deletedAt) await library.markSynced(localId, pull.serverTime, local.remoteHash, userId, local.clientUpdatedAt ?? local.updatedAt ?? local.created, local.deletedAt);
      else rejection ??= reason;
    }

    if (activeUser !== userId) return currentStatus;
    // Re-read: a preference change made during the request must not be overwritten.
    if (pull.prefs && prefsWin(readPrefs(), pull.prefs)) prefs.applyRemote(pull.prefs);

    writeCursor(userId, pull.serverTime);
    if (changed) library.changed();
    const pending = await library.pending(userId).catch(() => 0);
    if (activeUser !== userId) return currentStatus;
    publish({ state: rejection ? "error" : "synced", pending, at: Date.now(), message: rejection ?? undefined });
    return currentStatus;
  } catch (error) {
    if (changed) library.changed();
    if (activeUser !== userId) return currentStatus;
    const offline = typeof navigator !== "undefined" && navigator.onLine === false;
    const message = error instanceof Error ? error.message : "Could not sync looks.";
    const pending = await library.pending(userId).catch(() => 0);
    if (activeUser !== userId) return currentStatus;
    publish({
      state: offline ? "offline" : "error",
      pending,
      message: offline ? undefined : message,
    });
    return currentStatus;
  }
}

/** Push local changes and pull the account's. Safe to call often; only one runs. */
export function syncLooks(userId: number): Promise<LookSyncStatus> {
  if (!userId) return Promise.resolve(currentStatus);
  activeUser = userId;
  if (inFlight) {
    queuedUser = userId;
    return inFlight;
  }
  inFlight = runSync(userId).finally(() => {
    inFlight = null;
    const nextUser = queuedUser;
    queuedUser = null;
    if (nextUser != null && activeUser === nextUser) void syncLooks(nextUser);
  });
  return inFlight;
}

/** Debounce a sync after a local edit or preference change. */
export function requestLookSync(userId: number, delay = 1200) {
  activeUser = userId;
  if (debounce) clearTimeout(debounce);
  debounce = setTimeout(() => {
    debounce = null;
    if (activeUser === userId) void syncLooks(userId);
  }, delay);
}

export function cancelLookSync() {
  if (debounce) { clearTimeout(debounce); debounce = null; }
  queuedUser = null;
  activeUser = null;
}

// ---------------------------------------------------------------- React

/** Run account sync while signed in, and again on focus, reconnect or a local edit. */
export function useLookSync(userId: number | null): LookSyncStatus {
  const [status, setStatus] = useState(getLookSyncStatus);
  useEffect(() => subscribeLookSync(setStatus), []);

  useEffect(() => {
    library.setAccount(userId);
    prefs.setAccount(userId);
    cancelLookSync();
    if (userId == null) {
      publish({ state: "idle", pending: 0, message: undefined });
      return;
    }
    activeUser = userId;
    void syncLooks(userId);

    const onLocal = () => requestLookSync(userId);
    const onOnline = () => { void syncLooks(userId); };
    const onVisible = () => { if (document.visibilityState === "visible") void syncLooks(userId); };
    window.addEventListener(LIBRARY_LOCAL_EVENT, onLocal);
    window.addEventListener(PREFS_LOCAL_EVENT, onLocal);
    window.addEventListener("online", onOnline);
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      window.removeEventListener(LIBRARY_LOCAL_EVENT, onLocal);
      window.removeEventListener(PREFS_LOCAL_EVENT, onLocal);
      window.removeEventListener("online", onOnline);
      document.removeEventListener("visibilitychange", onVisible);
      cancelLookSync();
    };
  }, [userId]);

  return status;
}

/** Read-only subscription for the quiet status line. */
export function useLookSyncStatus(): LookSyncStatus {
  const [status, setStatus] = useState(getLookSyncStatus);
  useEffect(() => subscribeLookSync(setStatus), []);
  return status;
}
