/**
 * The .kinora look file, shared by the client and the server.
 *
 * The client writes and reads the file; the server stores the exact text and
 * validates its shape before accepting it. Keeping the format here means a
 * look saved on one device can be synced, backed up and re-opened without the
 * server having to understand every setting the engine has today.
 */
import { z } from "zod";

export const KINORA_FORMAT = "kinora-look";
export const KINORA_VERSION = 1;

const settingValue = z.union([z.number(), z.string(), z.boolean()]);

export const kinoraFileSchema = z.object({
  format: z.literal(KINORA_FORMAT),
  version: z.number().int().min(1).max(KINORA_VERSION),
  name: z.string().min(1).max(80),
  created: z.string(),
  app: z.string().default("Kinora"),
  /** The film stock / look the edit starts from. */
  stock: z.object({ id: z.string(), name: z.string() }).nullable(),
  /** Every other setting, by parameter name (colour and texture). */
  settings: z.record(settingValue),
  /** The colourist's grade (wheels, tone, HSL, finish, curves), by field name. */
  grade: z.unknown().optional(),
  /** Camera log format the look was last exported for (optional). */
  logSpace: z.object({ id: z.string(), name: z.string() }).optional(),
  /** A LUT the look builds on (imported, matched in Look Lab or learned from pairs). */
  custom: z.object({
    title: z.string(),
    size: z.number().int().min(2).max(65),
    encoding: z.literal("float32-le-base64"),
    // 65³ float32 is about 4.4 MB of base64. The server has a larger body cap
    // for look sync; this stops a single field from being unbounded.
    data: z.string().max(8_000_000),
  }).optional(),
  category: z.string().optional(),
  origin: z.string().optional(),
}).passthrough();

export type KinoraFile = z.infer<typeof kinoraFileSchema>;
