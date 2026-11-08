import { z } from "zod";
import { pgTable, text, serial, timestamp, integer, boolean } from "drizzle-orm/pg-core";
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
  folder: text("folder"), // Optional folder name for organization (Creator+ feature)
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
] as const;
export type AnalyticsEventName = (typeof ANALYTICS_EVENTS)[number];

export const analyticsEvents = pgTable("analytics_events", {
  id: serial("id").primaryKey(),
  name: text("name").notNull(),
  anonId: text("anon_id").notNull(),
  path: text("path"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
});

export const analyticsEventSchema = z.object({
  name: z.enum(ANALYTICS_EVENTS),
  anonId: z.string().trim().regex(/^[A-Za-z0-9-]{8,64}$/, "anonId must be 8-64 letters, digits or dashes"),
  path: z.string().max(80).regex(/^\/[A-Za-z0-9/_.\-]*$/).optional(),
});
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
