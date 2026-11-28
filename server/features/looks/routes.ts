/**
 * Account looks: the server side of the .kinora sync.
 *
 * The device stays the source of truth for photos and clips. A look is one
 * small file, so the account keeps the exact .kinora text plus a thumbnail.
 * Sync is last-writer-wins on the device clock; the server's clock is the
 * cursor, so a device can ask for everything that changed since its last sync.
 *
 *   GET    /api/looks                 metadata since a cursor, plus prefs
 *   POST   /api/looks/sync            push changes, pull everything new
 *   GET    /api/looks/:localId        one look's metadata
 *   GET    /api/looks/:localId/file   the .kinora file itself
 *   DELETE /api/looks/:localId        tombstone a look
 *   PUT    /api/look-prefs            hidden / favourites / categories
 */
import type { Express } from "express";
import { createHash } from "node:crypto";
import rateLimit from "express-rate-limit";
import { kinoraFileSchema, type KinoraFile } from "@shared/kinora";
import { lookPrefsInputSchema, lookSinceSchema, lookSyncSchema, LOOK_MAX_PER_ACCOUNT } from "@shared/schema";
import { requireAuth } from "../../middleware/tierGuard";
import { storage, type StoredLook, type StoredLookPrefs } from "../../core/storage";
import { logger } from "../../utils/logger";

/** Sync can be chatty (a device wakes up, edits, retries); keep it generous but bounded. */
const looksLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 600,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: "Too many look requests. Try again in a few minutes." },
});

const sha256 = (text: string) => createHash("sha256").update(text, "utf8").digest("hex");

/**
 * Strictly increasing server write time. A sync cursor is the last write time
 * returned to the device; the next write must be later even if both happen in
 * the same millisecond, or a change could be skipped.
 */
let lastWrite = 0;
const nextWrite = () => {
  lastWrite = Math.max(Date.now(), lastWrite + 1);
  return new Date(lastWrite);
};

/** The shared schema is the gate: a file that isn't a .kinora file never enters the account. */
function parseKinora(text: string): KinoraFile | null {
  try {
    const parsed = kinoraFileSchema.safeParse(JSON.parse(text));
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
}

function createdOf(file: KinoraFile, fallback: Date): Date {
  const d = new Date(file.created);
  return Number.isFinite(d.getTime()) ? d : fallback;
}

/** Metadata only: the file is fetched separately so a list stays small. */
function meta(l: StoredLook) {
  return {
    localId: l.localId,
    name: l.name,
    category: l.category,
    origin: l.origin,
    thumb: l.thumb,
    refThumbs: l.refThumbs,
    contentHash: l.contentHash,
    version: l.version,
    clientUpdatedAt: l.clientUpdatedAt.getTime(),
    createdAt: l.createdAt.getTime(),
    updatedAt: l.updatedAt.getTime(),
    deletedAt: l.deletedAt ? l.deletedAt.getTime() : null,
  };
}

function prefsOut(p: StoredLookPrefs) {
  return {
    hidden: p.hidden,
    favs: p.favs,
    categories: p.categories,
    updatedAt: p.updatedAt.getTime(),
  };
}

export function registerLooksRoutes(app: Express) {
  // Everything on the account, optionally only what changed after a cursor.
  app.get("/api/looks", requireAuth, looksLimiter, async (req, res) => {
    try {
      let since: Date | undefined;
      if (req.query.since !== undefined) {
        const parsed = lookSinceSchema.safeParse(req.query.since);
        if (!parsed.success) return res.status(400).json({ error: "since must be a millisecond timestamp." });
        since = new Date(parsed.data);
      }
      const userId = req.user!.id;
      // Capture the cursor before reading: a concurrent write after it is
      // returned again next time (duplicate), never skipped.
      const cursor = lastWrite || Date.now();
      const [rows, prefs] = await Promise.all([storage.listLooks(userId, since), storage.getLookPrefs(userId)]);
      res.json({ looks: rows.map(meta), prefs: prefs ? prefsOut(prefs) : null, serverTime: cursor });
    } catch (error) {
      logger.error("List looks error", error);
      res.status(500).json({ error: "Could not load looks." });
    }
  });

  // Push local changes and pull everything the device hasn't seen. One bad
  // file is reported in `rejected`; it never stops the rest of the batch.
  app.post("/api/looks/sync", requireAuth, looksLimiter, async (req, res) => {
    try {
      const body = lookSyncSchema.safeParse(req.body);
      if (!body.success) return res.status(400).json({ error: "That look sync request is not valid." });

      const userId = req.user!.id;
      const now = nextWrite();
      const touched = new Set<string>();
      const rejected: { localId: string; reason: string }[] = [];

      for (const change of body.data.changes) {
        const existing = await storage.getLook(userId, change.localId);
        const clientUpdatedAt = new Date(change.clientUpdatedAt);

        // The server already has a newer edit from another device: keep it and
        // send it back so this device can catch up.
        if (existing && existing.clientUpdatedAt.getTime() > change.clientUpdatedAt) {
          touched.add(change.localId);
          continue;
        }

        const text = change.file;
        const file = text ? parseKinora(text) : null;
        if (text && !file) {
          rejected.push({ localId: change.localId, reason: "That is not a valid .kinora look file." });
          continue;
        }
        if (!file && !existing) {
          rejected.push({
            localId: change.localId,
            reason: change.deletedAt ? "That look is not on the account." : "A look needs a .kinora file.",
          });
          continue;
        }

        if (change.deletedAt) {
          // A tombstone: keep the last file so a restore can still show it.
          const prev = existing;
          const row: StoredLook = {
            userId,
            localId: change.localId,
            name: file?.name ?? prev?.name ?? "Deleted look",
            category: file?.category ?? prev?.category ?? null,
            origin: file?.origin ?? prev?.origin ?? null,
            file: text ?? prev?.file ?? "",
            thumb: change.thumb === undefined ? prev?.thumb ?? null : change.thumb,
            refThumbs: change.refThumbs === undefined ? prev?.refThumbs ?? null : change.refThumbs,
            contentHash: text ? sha256(text) : prev?.contentHash ?? sha256(""),
            version: file?.version ?? prev?.version ?? 1,
            clientUpdatedAt,
            createdAt: prev?.createdAt ?? (file ? createdOf(file, now) : now),
            updatedAt: now,
            deletedAt: new Date(change.deletedAt),
          };
          await storage.upsertLook(row);
          touched.add(change.localId);
          continue;
        }

        if (!text || !file) {
          rejected.push({ localId: change.localId, reason: "A look needs a .kinora file." });
          continue;
        }

        // New looks (and restores) count against the account limit; tombstones don't.
        if ((!existing || existing.deletedAt) && (await storage.countLooks(userId)) >= LOOK_MAX_PER_ACCOUNT) {
          rejected.push({
            localId: change.localId,
            reason: `Your account can keep up to ${LOOK_MAX_PER_ACCOUNT} looks.`,
          });
          continue;
        }

        const row: StoredLook = {
          userId,
          localId: change.localId,
          name: file.name,
          category: file.category ?? null,
          origin: file.origin ?? null,
          file: text,
          thumb: change.thumb === undefined ? existing?.thumb ?? null : change.thumb,
          refThumbs: change.refThumbs === undefined ? existing?.refThumbs ?? null : change.refThumbs,
          contentHash: sha256(text),
          version: file.version,
          clientUpdatedAt,
          createdAt: existing?.createdAt ?? createdOf(file, now),
          updatedAt: now,
          deletedAt: null,
        };
        await storage.upsertLook(row);
        touched.add(change.localId);
      }

      let prefs = await storage.getLookPrefs(userId);
      if (body.data.prefs) {
        const at = new Date(body.data.prefs.updatedAt ?? Date.now());
        if (!prefs || at.getTime() >= prefs.updatedAt.getTime()) {
          prefs = await storage.setLookPrefs({
            userId,
            hidden: body.data.prefs.hidden,
            favs: body.data.prefs.favs,
            categories: body.data.prefs.categories,
            updatedAt: at,
          });
        }
      }

      const since = body.data.since ? new Date(body.data.since) : undefined;
      const rows = await storage.listLooks(userId, since);
      const byId = new Map(rows.map(l => [l.localId, l] as const));
      for (const id of touched) {
        const l = await storage.getLook(userId, id);
        if (l) byId.set(l.localId, l);
      }

      res.json({
        looks: Array.from(byId.values()).map(meta),
        prefs: prefs ? prefsOut(prefs) : null,
        serverTime: now.getTime(),
        rejected,
      });
    } catch (error) {
      logger.error("Look sync error", error);
      res.status(500).json({ error: "Could not sync looks." });
    }
  });

  // A light path for preferences on their own (the sync route also carries them).
  app.put("/api/look-prefs", requireAuth, looksLimiter, async (req, res) => {
    try {
      const parsed = lookPrefsInputSchema.safeParse(req.body);
      if (!parsed.success) return res.status(400).json({ error: "That look preferences request is not valid." });
      const userId = req.user!.id;
      const at = new Date(parsed.data.updatedAt ?? Date.now());
      const existing = await storage.getLookPrefs(userId);
      if (existing && at.getTime() < existing.updatedAt.getTime()) {
        return res.json({ prefs: prefsOut(existing) });
      }
      const prefs = await storage.setLookPrefs({
        userId,
        hidden: parsed.data.hidden,
        favs: parsed.data.favs,
        categories: parsed.data.categories,
        updatedAt: at,
      });
      res.json({ prefs: prefsOut(prefs) });
    } catch (error) {
      logger.error("Look preferences error", error);
      res.status(500).json({ error: "Could not save look preferences." });
    }
  });

  app.get("/api/looks/:localId/file", requireAuth, looksLimiter, async (req, res) => {
    try {
      const look = await storage.getLook(req.user!.id, req.params.localId);
      if (!look || look.deletedAt) return res.status(404).json({ error: "Look not found." });
      const base = (look.name || "look").replace(/[^\w.-]+/g, "_").slice(0, 60) || "look";
      res.setHeader("Content-Type", "application/json; charset=utf-8");
      res.setHeader("Content-Disposition", `attachment; filename="${base}.kinora"`);
      res.setHeader("Cache-Control", "no-store");
      res.send(look.file);
    } catch (error) {
      logger.error("Look file error", error);
      res.status(500).json({ error: "Could not load that look." });
    }
  });

  app.get("/api/looks/:localId", requireAuth, looksLimiter, async (req, res) => {
    try {
      const look = await storage.getLook(req.user!.id, req.params.localId);
      if (!look || look.deletedAt) return res.status(404).json({ error: "Look not found." });
      res.json({ look: meta(look) });
    } catch (error) {
      logger.error("Look error", error);
      res.status(500).json({ error: "Could not load that look." });
    }
  });

  app.delete("/api/looks/:localId", requireAuth, looksLimiter, async (req, res) => {
    try {
      const look = await storage.deleteLook(req.user!.id, req.params.localId, nextWrite());
      if (!look) return res.status(404).json({ error: "Look not found." });
      res.json({ deleted: true, look: meta(look) });
    } catch (error) {
      logger.error("Delete look error", error);
      res.status(500).json({ error: "Could not delete that look." });
    }
  });
}
