import { z } from "zod";
import { pgTable, text, serial, timestamp, integer, boolean, index, jsonb, uniqueIndex } from "drizzle-orm/pg-core";
import { createInsertSchema, createSelectSchema } from "drizzle-zod";

// User Schema
export const users = pgTable("users", {
  id: serial("id").primaryKey(),
  username: text("username"), // Optional - keeping for backwards compatibility
  password: text("password").notNull(),
  email: text("email").notNull().unique(),
  tier: text("tier").notNull().default("free"), // 'free', 'creator', 'pro', 'studio'
  tierExpiresAt: timestamp("tier_expires_at"), // Null for free tier, set for paid tiers
  stripeCustomerId: text("stripe_customer_id"),
  stripeSubscriptionId: text("stripe_subscription_id"),
  totalConversions: integer("total_conversions").notNull().default(0), // Lifetime total for free tier
  conversionsThisMonth: integer("conversions_this_month").notNull().default(0), // For paid tiers (stats only)
  previewsToday: integer("previews_today").notNull().default(0),
  lastResetDate: timestamp("last_reset_date").defaultNow().notNull(),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  // Profile personalization fields
  avatarUrl: text("avatar_url"),
  bannerUrl: text("banner_url"),
  bio: text("bio"),
  website: text("website"),
  twitter: text("twitter"),
  instagram: text("instagram"),
  linkedin: text("linkedin"),
  // Professional details
  occupation: text("occupation"), // e.g. "Cinematographer", "Colorist", "Editor", "Director", "Hobbyist"
  company: text("company"), // Optional company/studio name
  yearsExperience: text("years_experience"), // e.g. "0-2", "3-5", "6-10", "10+"
});

export const insertUserSchema = createInsertSchema(users).omit({
  id: true,
  createdAt: true,
  stripeCustomerId: true,
  stripeSubscriptionId: true,
}).extend({
  email: z.string().email("Please enter a valid email address"),
  password: z.string().min(6, "Password must be at least 6 characters"),
});

export type InsertUser = z.infer<typeof insertUserSchema>;
export type User = typeof users.$inferSelect;

// Session Table Schema (for express-session)
export const session = pgTable("session", {
  sid: text("sid").primaryKey(),
  sess: text("sess").notNull(),
  expire: timestamp("expire").notNull(),
});

// Password Reset Tokens Table
export const passwordResetTokens = pgTable("password_reset_tokens", {
  id: serial("id").primaryKey(),
  userId: integer("user_id").notNull().references(() => users.id, { onDelete: 'cascade' }),
  token: text("token").notNull().unique(),
  expiresAt: timestamp("expires_at").notNull(),
  used: boolean("used").notNull().default(false),
  createdAt: timestamp("created_at").defaultNow().notNull(),
});

export const insertPasswordResetTokenSchema = createInsertSchema(passwordResetTokens).omit({
  id: true,
  createdAt: true,
});

export type InsertPasswordResetToken = z.infer<typeof insertPasswordResetTokenSchema>;
export type PasswordResetToken = typeof passwordResetTokens.$inferSelect;

// Preset Table Schema (for user-saved presets)
export const presets = pgTable("presets", {
  id: serial("id").primaryKey(),
  userId: integer("user_id").notNull().references(() => users.id),
  name: text("name").notNull(),
  description: text("description"),
  folder: text("folder"), // Optional folder name for organization (Plus feature)
  lutData: text("lut_data").notNull(), // Serialized LUT file content
  format: text("format").notNull(), // 'cube' or '3dl'
  isPublic: boolean("is_public").notNull().default(false),
  createdAt: timestamp("created_at").defaultNow().notNull(),
});

export const insertPresetSchema = createInsertSchema(presets).omit({
  id: true,
  createdAt: true,
});

export type InsertPreset = z.infer<typeof insertPresetSchema>;
export type SavedPreset = typeof presets.$inferSelect;

// ---------------------------------------------------------------- Looks: account sync
// One row per saved look per account. `file` is the exact .kinora text; the
// server validates its shape (shared/kinora.ts) but never needs to understand
// every setting the engine has today. `localId` is the id the device gave the
// look, so a look keeps its identity across devices. `clientUpdatedAt` is the
// device's clock (last writer wins); `updatedAt` is the server's cursor.
export const looks = pgTable("looks", {
  id: serial("id").primaryKey(),
  userId: integer("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  localId: text("local_id").notNull(),
  name: text("name").notNull(),
  category: text("category"),
  origin: text("origin"),
  file: text("file").notNull(),
  thumb: text("thumb"),
  refThumbs: jsonb("ref_thumbs").$type<string[]>(),
  contentHash: text("content_hash").notNull(),
  version: integer("version").notNull().default(1),
  clientUpdatedAt: timestamp("client_updated_at").notNull(),
  createdAt: timestamp("created_at").notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
  deletedAt: timestamp("deleted_at"),
}, (t) => [
  uniqueIndex("looks_user_local_idx").on(t.userId, t.localId),
  index("looks_user_updated_idx").on(t.userId, t.updatedAt),
]);

/** Look preferences travel with the account: hidden, favourites and categories. */
export const lookPrefs = pgTable("look_prefs", {
  userId: integer("user_id").primaryKey().references(() => users.id, { onDelete: "cascade" }),
  hidden: jsonb("hidden").$type<string[]>().notNull(),
  favs: jsonb("favs").$type<string[]>().notNull(),
  categories: jsonb("categories").$type<string[]>().notNull(),
  updatedAt: timestamp("updated_at").notNull(),
});

export type LookRow = typeof looks.$inferSelect;
export type LookPrefsRow = typeof lookPrefs.$inferSelect;

/** A .kinora file can carry a 65³ float32 LUT (~4.4 MB base64) plus settings. */
export const LOOK_FILE_MAX = 9_000_000;
export const LOOK_THUMB_MAX = 400_000;
export const LOOK_SYNC_MAX_CHANGES = 10;
export const LOOK_MAX_PER_ACCOUNT = 500;

export const lookPrefsInputSchema = z.object({
  hidden: z.array(z.string().max(200)).max(500).default([]),
  favs: z.array(z.string().max(200)).max(500).default([]),
  categories: z.array(z.string().max(80)).max(100).default([]),
  /** Device clock in ms, for last-writer-wins. */
  updatedAt: z.number().int().nonnegative().max(9_999_999_999_999).optional(),
});
export type LookPrefsInput = z.infer<typeof lookPrefsInputSchema>;

export const lookSyncChangeSchema = z.object({
  localId: z.string().min(1).max(120).regex(/^[A-Za-z0-9._:-]+$/, "Invalid look id."),
  /** The exact .kinora text. Omitted for a tombstone when the server already has the file. */
  file: z.string().max(LOOK_FILE_MAX).optional(),
  thumb: z.string().max(LOOK_THUMB_MAX).nullable().optional(),
  refThumbs: z.array(z.string().max(LOOK_THUMB_MAX)).max(5).nullable().optional(),
  /** Device clock in ms, for last-writer-wins. */
  clientUpdatedAt: z.number().int().nonnegative().max(9_999_999_999_999),
  /** Set to delete (a tombstone), in ms. */
  deletedAt: z.number().int().nonnegative().max(9_999_999_999_999).optional(),
}).refine(c => !!c.file || !!c.deletedAt, { message: "A look change needs a file or a deletedAt." });
export type LookSyncChange = z.infer<typeof lookSyncChangeSchema>;

export const lookSyncSchema = z.object({
  /** Server cursor from the previous sync (ms). */
  since: z.number().int().nonnegative().max(9_999_999_999_999).optional(),
  changes: z.array(lookSyncChangeSchema).max(LOOK_SYNC_MAX_CHANGES).default([]),
  prefs: lookPrefsInputSchema.optional(),
});
export type LookSyncInput = z.infer<typeof lookSyncSchema>;

/** ?since= is a millisecond timestamp; anything else is a client mistake. */
export const lookSinceSchema = z.coerce.number().int().nonnegative().max(9_999_999_999_999);

// ---------------------------------------------------------------- Growth: analytics and waitlist
// First-party product counts. Each row is an event name, a random anonymous ID
// the browser made up (not the account) and the path. No IP, email or user ID.
export const ANALYTICS_EVENTS = [
  "landing_view",
  "open_kinora_click",
  "first_look_applied",
  "first_export",
  "waitlist_signup",
  "pack_download",
  "plans_view",
  "checkout_start",
  "purchase_complete",
  "feedback_sent",
  // Activation (onboarding checklist, export prompt) and the post-export Plans sheet.
  "sign_up",
  "export_prompt_view",
  "export_prompt_click",
  "plans_sheet_view",
  "plans_sheet_click",
  // A/B experiments (shared/experiments.ts): sent once per browser per experiment, with experiment + variant.
  "experiment_exposure",
] as const;
export type AnalyticsEventName = (typeof ANALYTICS_EVENTS)[number];
/** The product events shown as counts and funnel steps in /admin (exposures have their own section). */
export const FUNNEL_EVENTS = ANALYTICS_EVENTS.filter((n) => n !== "experiment_exposure") as Exclude<AnalyticsEventName, "experiment_exposure">[];

export const analyticsEvents = pgTable("analytics_events", {
  id: serial("id").primaryKey(),
  name: text("name").notNull(),
  anonId: text("anon_id").notNull(),
  path: text("path"),
  // Set on experiment_exposure events only.
  experiment: text("experiment"),
  variant: text("variant"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
});

const EXP_ID_RE = /^[a-z0-9_]{1,40}$/;
export const analyticsEventSchema = z.object({
  name: z.enum(ANALYTICS_EVENTS),
  anonId: z.string().trim().regex(/^[A-Za-z0-9-]{8,64}$/, "anonId must be 8-64 letters, digits or dashes"),
  path: z.string().max(80).regex(/^\/[A-Za-z0-9/_.\-]*$/).optional(),
  // Checked against shared/experiments.ts by the server route.
  experiment: z.string().regex(EXP_ID_RE).optional(),
  variant: z.string().regex(EXP_ID_RE).optional(),
}).refine((e) => (e.name === "experiment_exposure") === !!(e.experiment && e.variant), { message: "experiment and variant go with experiment_exposure only" });
export type AnalyticsEventInput = z.infer<typeof analyticsEventSchema>;

// The iPhone beta waitlist: email, what they shoot on, an optional handle.
export const WAITLIST_DEVICES = ["iphone", "dji", "other"] as const;
export type WaitlistDevice = (typeof WAITLIST_DEVICES)[number];

export const waitlist = pgTable("waitlist", {
  id: serial("id").primaryKey(),
  email: text("email").notNull().unique(),
  device: text("device").notNull(),
  handle: text("handle"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  // Beta invite, stored with the entry: a single-use code with an expiry.
  inviteCode: text("invite_code").unique(),
  invitedAt: timestamp("invited_at"),
  inviteExpiresAt: timestamp("invite_expires_at"),
  inviteEmailedAt: timestamp("invite_emailed_at"),
  inviteUsedBy: integer("invite_used_by"),
  inviteUsedAt: timestamp("invite_used_at"),
});
export type WaitlistEntry = typeof waitlist.$inferSelect;

export const waitlistSignupSchema = z.object({
  email: z.string().trim().toLowerCase().min(3, "Enter your email.").max(254, "That email is too long.").email("Enter a valid email, like you@example.com."),
  device: z.enum(WAITLIST_DEVICES, { errorMap: () => ({ message: "Pick what you shoot on: iPhone, DJI or other." }) }),
  handle: z.string().trim().max(40, "Keep the handle under 40 characters.")
    .regex(/^@?[A-Za-z0-9._-]*$/, "A handle can use letters, numbers, dots, dashes and underscores.")
    .optional().transform(v => (v ? v.replace(/^@?/, "@") : undefined)),
  // Honeypot: real people never see or fill this field.
  website: z.string().max(0).optional(),
});
export type WaitlistSignup = z.infer<typeof waitlistSignupSchema>;

// ---------------------------------------------------------------- Commerce: one-time purchases
// One row per completed Stripe Checkout in payment mode (LUT packs, Founder
// lifetime). The Stripe session id is unique, so a webhook retried by Stripe
// records the purchase once.
export const purchases = pgTable("purchases", {
  id: serial("id").primaryKey(),
  userId: integer("user_id").notNull(),
  product: text("product").notNull(), // pack_starter | pack_cineprint | pro_lifetime
  stripeSessionId: text("stripe_session_id").notNull().unique(),
  stripePaymentIntentId: text("stripe_payment_intent_id"),
  amountTotal: integer("amount_total"), // smallest currency unit, as Stripe reports it
  currency: text("currency"),
  email: text("email"),
  status: text("status").notNull().default("completed"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
});
export type Purchase = typeof purchases.$inferSelect;

// ---------------------------------------------------------------- Beta: members and feedback
// A user who redeemed a beta invite. The row is the account's beta flag; it
// also keeps the first-run checklist ticks.
export const BETA_STEPS = ["develop_photo", "print_lab", "export_lut", "recipe_card", "feedback"] as const;
export type BetaStep = (typeof BETA_STEPS)[number];

export const betaMembers = pgTable("beta_members", {
  userId: integer("user_id").primaryKey(),
  inviteCode: text("invite_code"),
  steps: text("steps").notNull().default("[]"), // JSON array of BetaStep
  joinedAt: timestamp("joined_at").defaultNow().notNull(),
});

export const feedback = pgTable("feedback", {
  id: serial("id").primaryKey(),
  userId: integer("user_id"),
  email: text("email"),
  message: text("message").notNull(),
  page: text("page"),
  screenshot: text("screenshot"), // data:image/jpeg;base64,... (downscaled in the browser)
  userAgent: text("user_agent"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
});
export type FeedbackRow = typeof feedback.$inferSelect;

export const FEEDBACK_SCREENSHOT_MAX = 1_500_000; // characters of data URL (~1.1 MB image)
export const feedbackSchema = z.object({
  message: z.string().trim().min(3, "Tell us a little more: at least a few words.").max(5000, "Keep it under 5,000 characters."),
  page: z.string().max(200).optional(),
  screenshot: z.string().max(FEEDBACK_SCREENSHOT_MAX, "That screenshot is too large. Try a smaller one.")
    .regex(/^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/, "The screenshot must be a PNG, JPEG or WebP image.")
    .optional(),
});

// ---------------------------------------------------------------- Channels, emails and referrals
// Each table is also created by its store (IF NOT EXISTS, same names and
// constraint names) so a server that hasn't run `npm run db:push` still works.

/** One row per anonymous browser id: its first and latest channel, and when it signed up, applied a look, exported. */
export const visitors = pgTable("visitors", {
  anonId: text("anon_id").primaryKey(),
  firstChannel: text("first_channel").notNull(),
  firstSource: text("first_source"),
  firstMedium: text("first_medium"),
  firstCampaign: text("first_campaign"),
  firstRef: text("first_ref"),
  firstReferrer: text("first_referrer"),
  firstLanding: text("first_landing"),
  firstAt: timestamp("first_at").defaultNow().notNull(),
  lastChannel: text("last_channel").notNull(),
  lastSource: text("last_source"),
  lastMedium: text("last_medium"),
  lastCampaign: text("last_campaign"),
  lastRef: text("last_ref"),
  lastAt: timestamp("last_at").defaultNow().notNull(),
  userId: integer("user_id"),
  signedUpAt: timestamp("signed_up_at"),
  firstLookAt: timestamp("first_look_at"),
  firstExportAt: timestamp("first_export_at"),
}, (t) => [index("visitors_user_idx").on(t.userId), index("visitors_first_at_idx").on(t.firstAt)]);

/** Visitors who send Do Not Track / Global Privacy Control: a count per UTC day, no id. */
export const attributionUnknown = pgTable("attribution_unknown", {
  day: text("day").primaryKey(),
  visits: integer("visits").notNull().default(0),
  signups: integer("signups").notNull().default(0),
});

/** Admin-entered marketing spend, per channel per month ("2026-11|tiktok"). */
export const channelSpend = pgTable("channel_spend", {
  key: text("key").primaryKey(),
  month: text("month").notNull(),
  channel: text("channel").notNull(),
  amountCents: integer("amount_cents").notNull().default(0),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
});

export const adminSettings = pgTable("admin_settings", {
  key: text("key").primaryKey(),
  value: text("value").notNull(),
});

/** Money received: paid subscription invoices and one-time purchases, once each (source id = invoice or checkout session). */
export const payments = pgTable("payments", {
  id: serial("id").primaryKey(),
  sourceId: text("source_id").notNull().unique(),
  userId: integer("user_id").notNull(),
  kind: text("kind").notNull(), // invoice | one_time
  amountCents: integer("amount_cents").notNull(),
  currency: text("currency"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
}, (t) => [index("payments_user_idx").on(t.userId)]);

/** Per-account onboarding: first look on their own photo, first export, when the Plans sheet was last shown. */
export const userProgress = pgTable("user_progress", {
  userId: integer("user_id").primaryKey(),
  firstLookAt: timestamp("first_look_at"),
  firstExportAt: timestamp("first_export_at"),
  plansSheetAt: timestamp("plans_sheet_at"),
});

/** Scheduled and sent sequence emails. dedupe_key is unique, so nothing is sent twice. */
export const emailSends = pgTable("email_sends", {
  id: serial("id").primaryKey(),
  dedupeKey: text("dedupe_key").notNull().unique(),
  userId: integer("user_id"),
  email: text("email").notNull(),
  sequence: text("sequence").notNull(),
  template: text("template").notNull(),
  dueAt: timestamp("due_at").notNull(),
  status: text("status").notNull().default("pending"), // pending | sending | sent | skipped | failed
  attempts: integer("attempts").notNull().default(0),
  lockedAt: timestamp("locked_at"),
  sentAt: timestamp("sent_at"),
  providerId: text("provider_id"),
  error: text("error"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
}, (t) => [index("email_sends_due_idx").on(t.dueAt), index("email_sends_email_idx").on(t.email)]);

/** Addresses that unsubscribed from sequence emails (transactional receipts still go). */
export const emailSuppressions = pgTable("email_suppressions", {
  email: text("email").primaryKey(),
  reason: text("reason").notNull(),
  createdAt: timestamp("created_at").defaultNow().notNull(),
});

/** A lease so only one server process runs the email worker at a time. */
export const workerLocks = pgTable("worker_locks", {
  name: text("name").primaryKey(),
  holder: text("holder").notNull(),
  until: timestamp("until").notNull(),
});

/** "Give a month, get a month": each member's code, and who joined with it. */
export const referralCodes = pgTable("referral_codes", {
  userId: integer("user_id").primaryKey(),
  code: text("code").notNull().unique(),
  createdAt: timestamp("created_at").defaultNow().notNull(),
});

export const referrals = pgTable("referrals", {
  id: serial("id").primaryKey(),
  referrerId: integer("referrer_id").notNull(),
  referredId: integer("referred_id").notNull().unique(),
  code: text("code").notNull(),
  status: text("status").notNull().default("signed_up"), // signed_up | rewarding | rewarded | capped | reward_failed
  createdAt: timestamp("created_at").defaultNow().notNull(),
  paidAt: timestamp("paid_at"),
  rewardedAt: timestamp("rewarded_at"),
  invoiceId: text("invoice_id"),
  note: text("note"),
}, (t) => [index("referrals_referrer_idx").on(t.referrerId)]);

// LUT Analysis Response Schema
export const lutAnalysisSchema = z.object({
  dominantColors: z.array(z.object({
    rgb: z.tuple([z.number(), z.number(), z.number()]),
    hex: z.string(),
    percentage: z.number(),
  })),
  averageBrightness: z.number(),
  averageSaturation: z.number(),
  rgbHistogram: z.object({
    red: z.array(z.number()),
    green: z.array(z.number()),
    blue: z.array(z.number()),
  }),
});

export type LutAnalysis = z.infer<typeof lutAnalysisSchema>;

// LUT Generation Request Schema
export const lutGenerationSchema = z.object({
  imageData: z.string(), // base64 encoded image
  gridSize: z.enum(["17", "33", "65"]),
  intensity: z.number().min(0).max(100),
  format: z.enum([".cube", ".3dl", ".lut", ".look", ".xmp", ".dctl"]),
  precision: z.enum(["8", "10", "12"]).default("10"),
  exportPreview: z.boolean().default(false),
});

export type LutGenerationRequest = z.infer<typeof lutGenerationSchema>;

// LUT Generation Response Schema
export const lutResponseSchema = z.object({
  lutData: z.string(), // LUT file content
  filename: z.string(),
  format: z.string(),
  gridSize: z.string(),
  previewData: z.string().optional(), // base64 preview image if exportPreview was true
  sourcePreview: z.string().optional(), // base64 source frame (paired extraction)
  // Paired before/after extraction reports measured fidelity (all optional).
  fidelity: z
    .object({
      coverage: z.number(), // fraction of LUT cells with direct observations
      meanDeltaE: z.number(), // mean CIE76 ΔE between LUT(before) and actual after
      maxDeltaE: z.number(),
    })
    .optional(),
});

export type LutResponse = z.infer<typeof lutResponseSchema>;

// Advanced Color Controls Schema
export const advancedControlsSchema = z.object({
  shadows: z.object({
    brightness: z.number().min(-100).max(100).default(0),
    saturation: z.number().min(-100).max(100).default(0),
    hue: z.number().min(-180).max(180).default(0),
  }).default({ brightness: 0, saturation: 0, hue: 0 }),
  midtones: z.object({
    brightness: z.number().min(-100).max(100).default(0),
    saturation: z.number().min(-100).max(100).default(0),
    hue: z.number().min(-180).max(180).default(0),
  }).default({ brightness: 0, saturation: 0, hue: 0 }),
  highlights: z.object({
    brightness: z.number().min(-100).max(100).default(0),
    saturation: z.number().min(-100).max(100).default(0),
    hue: z.number().min(-180).max(180).default(0),
  }).default({ brightness: 0, saturation: 0, hue: 0 }),
  temperature: z.number().min(-100).max(100).default(0),
  tint: z.number().min(-100).max(100).default(0),
  splitToning: z.object({
    shadowColor: z.string().default("#000000"),
    highlightColor: z.string().default("#ffffff"),
    balance: z.number().min(0).max(100).default(50),
  }).default({ shadowColor: "#000000", highlightColor: "#ffffff", balance: 50 }),
});

export type AdvancedControls = z.infer<typeof advancedControlsSchema>;

// Preset Schema
export const presetSchema = z.object({
  id: z.string(),
  name: z.string(),
  description: z.string().optional(),
  controls: advancedControlsSchema,
  intensity: z.number().min(0).max(100).default(100),
  isCustom: z.boolean().default(false),
  thumbnail: z.string().optional(),
});

export type Preset = z.infer<typeof presetSchema>;

// Extended LUT Generation with Advanced Controls
export const extendedLutGenerationSchema = lutGenerationSchema.extend({
  advancedControls: advancedControlsSchema.optional(),
  presetId: z.string().optional(),
  precision: z.enum(["8", "10", "12"]).default("10"),
  exportPreview: z.boolean().default(false),
  lutType: z.enum(["creative", "technical", "cinematic", "neutral"]).default("creative"),
  lutPurpose: z.enum(["color-correction", "look", "grading", "matching"]).default("look"),
});

// Batch Image Schema
export const batchImageSchema = z.object({
  id: z.string(),
  name: z.string(),
  imageData: z.string(), // base64 encoded image
  previewData: z.string().optional(), // preview with LUT applied
});

export type BatchImage = z.infer<typeof batchImageSchema>;

// Batch LUT Request Schema
export const batchLutRequestSchema = z.object({
  images: z.array(batchImageSchema),
  gridSize: z.enum(["17", "33", "65"]),
  intensity: z.number().min(0).max(100),
  format: z.enum(["cube", "3dl"]),
  precision: z.enum(["8", "10", "12"]).default("10"),
  exportPreview: z.boolean().default(false),
  advancedControls: advancedControlsSchema.optional(),
  presetId: z.string().optional(),
});

export type BatchLutRequest = z.infer<typeof batchLutRequestSchema>;
