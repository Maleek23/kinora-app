import type { Express } from "express";
import { createServer, type Server } from "http";
import multer from "multer";
import JSZip from "jszip";
import sharp from "sharp";
import Stripe from "stripe";
import { analyzeImage } from "../features/lut/analyzer";
import { generateLUT, applyLUTToImage } from "../features/lut/generator";
import { generateVideoLUT, lutPointsToMap } from "../features/lut/video";
import { generatePairedLUT } from "../features/lut/paired";
import { buildLookFromReferences } from "../features/lut/reference-look";
import { DEFAULT_SEED } from "../features/lut/color-science";
import { parseLUT, convertLUT, type ParsedLUT } from "../features/lut/parser";
import { lutGenerationSchema, extendedLutGenerationSchema, batchLutRequestSchema } from "@shared/schema";
import { EDITOR_WORKFLOWS, EDITOR_TARGETS, buildEditorRecipe } from "@shared/resolve-workflows";
import { setupAuth, hashPassword, comparePasswords } from "../core/auth";
import { requireAuth, requireTier } from "../middleware/tierGuard";
import { normalizeTier, tierAtLeast, BILLING_PLANS, type BillingPlanId } from "@shared/tiers";
import { dynamicRateLimiter } from "../middleware/rateLimiter";
import { hasFeature, canConvert } from "../middleware/validation";
import { checkUsageLimit, incrementUsage, getUsageLimits } from "../features/usage/tracker";
import { sendLutEmail } from "../features/email/sender";
import { logger } from "../utils/logger";
import { publicUrl } from "../utils/site";
import { registerGrowthRoutes } from "../features/growth/routes";
import { registerSeoRoutes } from "../features/growth/seo";
import { registerCommerceRoutes, registerStripeWebhook } from "../features/commerce/routes";
import { warmPackCache } from "../features/commerce/packs";

import { annualTrialDays, trialEligible } from "../features/commerce/trial";
import { registerAdminGovernance } from "../features/admin/governance";
import { registerAppleRoutes } from "../features/commerce/apple";
import { detachCommunityUser, registerCommunityRoutes } from "../features/community/routes";
import { detachRollUser, registerRollRoutes } from "../features/rolls/routes";
import { registerLooksRoutes } from "../features/looks/routes";
import { detachRetentionUser, registerRetentionRoutes, trackActivity } from "../features/retention/routes";
import { startRollNotifier } from "../features/rolls/notify";
import { registerBetaRoutes } from "../features/beta/routes";
import { registerChannelRoutes } from "../features/channels/routes";
import { registerEmailSequenceRoutes, startEmailWorker } from "../features/email/sequences";
import { registerReferralRoutes } from "../features/referrals/program";

// Configure multer with file validation
const upload = multer({ 
  storage: multer.memoryStorage(),
  fileFilter: (req, file, cb) => {
    const allowedMimeTypes = [
      'text/plain',           // .cube, .3dl, .lut
      'application/octet-stream', // generic
      'image/png',            // .png
      'image/jpeg',           // .jpg, .jpeg
      'image/webp',           // .webp
      'image/heic',           // .heic
      'image/heif',           // .heif
      'image/tiff',           // .tiff, .tif
      'image/bmp',            // .bmp
      'image/gif',            // .gif
      'video/mp4',            // .mp4
      'video/quicktime',      // .mov
      'video/x-msvideo',      // .avi
      'video/webm',           // .webm (Android and browser recordings)
      'video/x-matroska'      // .mkv
    ];
    
    const allowedExtensions = [
      '.cube', '.3dl', '.lut', '.look',  // LUT formats
      '.png', '.jpg', '.jpeg', '.webp', '.heic', '.heif', '.tiff', '.tif', '.bmp', '.gif',  // Image formats
      '.mp4', '.mov', '.avi', '.webm', '.mkv'  // Video formats (the client's upload zone offers all of these)
    ];
    const ext = file.originalname.toLowerCase().substring(file.originalname.lastIndexOf('.'));
    
    if (allowedMimeTypes.includes(file.mimetype) || allowedExtensions.includes(ext)) {
      cb(null, true);
    } else {
      // A rejected upload is the client's mistake, not a server failure: answer 400, not 500
      const err = new Error(`Unsupported file type: ${file.mimetype}. Supported formats: LUT (.cube, .3dl, .lut), Images (.png, .jpg, .webp, .heic, .tiff, .bmp, .gif), Video (.mp4, .mov, .avi, .webm, .mkv)`);
      (err as Error & { status: number }).status = 400;
      cb(err);
    }
  },
  limits: {
    fileSize: 200 * 1024 * 1024 // 200MB hard cap; per-plan limits are checked per route
  }
});

// Cache LUT maps for preview generation
const lutCache = new Map<string, { map: Map<string, any>, gridSize: number }>();

/**
 * A baked DCTL is a source file, not a data table: 65^3 points would emit a
 * multi-megabyte array that Resolve's compiler will not take. Refuse the
 * combination up front with an actionable message instead of failing at 500.
 */
function dctlGridError(format: string, gridSize: string): string | null {
  const normalised = format.replace(/^\./, "");
  if (normalised === "dctl" && gridSize === "65") {
    return "DCTL export is capped at 33×33×33. Choose 17 or 33 for DCTL, or export .cube at 65.";
  }
  return null;
}

/** Where Stripe sends people back to: PUBLIC_URL when set, never a header the caller controls in production. */
function returnOrigin(req: import("express").Request): string {
  if (process.env.PUBLIC_URL) return publicUrl();
  return process.env.NODE_ENV === "production" ? publicUrl() : (req.headers.origin || publicUrl());
}

export async function registerRoutes(app: Express): Promise<Server> {
  // Reference: blueprint:javascript_auth_all_persistance
  // Sets up /api/register, /api/login, /api/logout, /api/user
  // One "active day" per signed-in person per day, for the retention cohorts in /admin
  trackActivity(app);
  setupAuth(app);
  // Founder-only admin: emailed second check and audit log on every /api/admin route (mounted first)
  registerAdminGovernance(app);
  // App Store subscriptions (the iPhone app's in-app purchases)
  registerAppleRoutes(app);
  // Community: public profiles and shared edits, with reporting, blocking and moderation
  registerCommunityRoutes(app);
  registerRollRoutes(app);
  // Account looks: .kinora files, thumbnails and look preferences, offline-first sync
  registerLooksRoutes(app);
  registerRetentionRoutes(app);

  // First-party analytics, the iPhone beta waitlist and the admin growth view
  registerGrowthRoutes(app);
  registerSeoRoutes(app);
  // Beta: admin invites, invite redeem, first-run checklist, in-app feedback
  registerBetaRoutes(app);
  // Channel attribution, onboarding progress and the admin Channels table
  registerChannelRoutes(app);
  // Sequence emails (waitlist, beta, pack buyers, nudges): unsubscribe, the cron route, the worker
  registerEmailSequenceRoutes(app);
  startEmailWorker();
  startRollNotifier();

  // Get usage statistics for current user
  app.get("/api/usage", requireAuth, async (req, res) => {
    try {
      const user = req.user!;
      const limits = getUsageLimits(user.tier);

      // For free tier, use totalConversions for lifetime tracking
      // For paid tiers, conversionsThisMonth is still used for analytics
      const relevantUsage = user.tier === 'free' 
        ? (user.totalConversions || 0)
        : (user.conversionsThisMonth || 0);

      res.json({
        tier: user.tier,
        conversionsThisMonth: user.conversionsThisMonth || 0,
        totalConversions: user.totalConversions || 0,
        limit: limits.limit,
        unlimited: limits.unlimited,
        payPerUse: limits.payPerUse,
        pricePerUse: limits.pricePerUse,
        lastResetDate: user.lastResetDate,
        conversionsRemaining: limits.unlimited ? Infinity : Math.max(0, limits.limit - relevantUsage)
      });
    } catch (error) {
      logger.error("Usage stats error", error);
      res.status(500).json({ error: "Failed to get usage statistics" });
    }
  });

  // Update user profile
  app.patch("/api/user/profile", requireAuth, async (req, res) => {
    try {
      const user = req.user!;
      const { storage } = await import("../core/storage");
      
      // Only include fields that are actually provided (not undefined or empty string)
      const updates: any = {};
      const allowedFields = ['username', 'occupation', 'company', 'yearsExperience', 'bio', 'website', 'twitter', 'instagram', 'linkedin'];
      
      for (const field of allowedFields) {
        if (req.body[field] !== undefined) {
          // Convert empty strings to null for optional fields
          updates[field] = req.body[field] === '' ? null : req.body[field];
        }
      }

      // Validate occupation and yearsExperience if provided
      if (updates.occupation && !['cinematographer', 'colorist', 'editor', 'director', 'photographer', 'content_creator', 'student', 'hobbyist', 'other'].includes(updates.occupation)) {
        return res.status(400).json({ error: "Invalid occupation value" });
      }

      if (updates.yearsExperience && !['beginner', '1-2', '3-5', '6-10', '10+'].includes(updates.yearsExperience)) {
        return res.status(400).json({ error: "Invalid experience value" });
      }

      // Only update if there are actual changes
      if (Object.keys(updates).length === 0) {
        return res.json({ success: true, message: "No changes to update" });
      }
      
      await storage.updateUserProfile(user.id, updates);

      res.json({ success: true });
    } catch (error) {
      logger.error("Profile update error", error);
      res.status(500).json({ error: "Failed to update profile" });
    }
  });

  // Update user password
  app.patch("/api/user/password", requireAuth, async (req, res) => {
    try {
      const user = req.user!;
      const { storage } = await import("../core/storage");
      
      const { currentPassword, newPassword } = req.body;

      // Validate input
      if (!currentPassword || typeof currentPassword !== 'string') {
        return res.status(400).json({ error: "Current password is required" });
      }

      if (!newPassword || typeof newPassword !== 'string') {
        return res.status(400).json({ error: "New password is required" });
      }

      if (newPassword.length < 6) {
        return res.status(400).json({ error: "New password must be at least 6 characters" });
      }

      if (newPassword.length > 100) {
        return res.status(400).json({ error: "New password is too long" });
      }

      // Verify current password
      const isValid = await comparePasswords(currentPassword, user.password);
      if (!isValid) {
        return res.status(401).json({ error: "Current password is incorrect" });
      }

      // Hash new password and update
      const hashedPassword = await hashPassword(newPassword);
      await storage.updateUserPassword(user.id, hashedPassword);

      // Sessions carry a fingerprint of the password (core/auth.ts): other devices
      // are now signed out. Re-issue this session so this device stays signed in.
      req.login({ ...user, password: hashedPassword }, (err) => {
        if (err) logger.error("Session refresh after password change failed", err);
        res.json({ success: true });
      });
    } catch (error) {
      logger.error("Password update error", error);
      res.status(500).json({ error: "Failed to update password" });
    }
  });

  // Reference: blueprint:javascript_stripe
  // Initialize Stripe (only if keys are present)
  let stripe: Stripe | null = null;
  if (process.env.STRIPE_SECRET_KEY) {
    stripe = new Stripe(process.env.STRIPE_SECRET_KEY, {
      apiVersion: "2025-09-30.clover",
    });
  }

  /**
   * Plans: which checkout plans have a Stripe Price ID configured.
   * Never returns the IDs themselves.
   */
  app.get("/api/billing/plans", (req, res) => {
    const plans = Object.values(BILLING_PLANS).map((p) => ({
      id: p.id,
      tier: p.tier,
      interval: p.interval,
      available: !!stripe && !!process.env[p.envVar],
    }));
    // Free-trial days on yearly plans (0 = none), so Plans never promises a trial checkout won't give.
    // trialEligible: a quick check for the signed-in account (checkout re-checks with Stripe)
    res.json({ checkoutEnabled: !!stripe, plans, annualTrialDays: annualTrialDays(), trialEligible: !req.user?.stripeSubscriptionId });
  });

  /**
   * Start a Stripe Checkout subscription for one plan.
   * Body: { plan: "plus_monthly" | "plus_yearly" | "pro_monthly" | "pro_yearly" }.
   * The amount comes from the Stripe Price ID in the environment, never from
   * this code. Missing IDs refuse checkout with 503 and a clear message.
   */
  app.post("/api/create-checkout-session", requireAuth, async (req, res) => {
    // Older clients posted { tier }; treat that as the monthly plan for the tier.
    const requested = String(req.body?.plan || (req.body?.tier ? `${normalizeTier(req.body.tier)}_monthly` : ""));
    const plan = BILLING_PLANS[requested as BillingPlanId];
    if (!plan) {
      return res.status(400).json({ error: "Choose Plus or Pro, monthly or yearly.", code: "unknown_plan" });
    }

    const priceId = process.env[plan.envVar];
    if (!priceId) {
      console.warn(`Checkout refused: ${plan.envVar} is not set`);
      return res.status(503).json({
        error: "Checkout for this plan isn't set up yet. No payment was taken. Please try again later.",
        code: "price_not_configured",
        plan: plan.id,
      });
    }
    if (!stripe) {
      return res.status(503).json({
        error: "Payments aren't available right now. No payment was taken.",
        code: "billing_not_configured",
      });
    }
    if (!req.user) {
      return res.status(401).json({ error: "Log in to choose a plan." });
    }
    if (req.user.lifetimePro) {
      return res.status(409).json({ error: "You have Founder Pro lifetime, so there's nothing to subscribe to. No payment was taken.", code: "lifetime_owned" });
    }

    try {
      const user = req.user;
      const { storage } = await import("../core/storage");

      let customerId = user.stripeCustomerId;
      if (!customerId) {
        const customer = await stripe.customers.create({
          email: user.email || undefined,
          metadata: { userId: user.id.toString(), username: user.username },
        });
        customerId = customer.id;
        await storage.updateUserStripeInfo(user.id, customerId, "");
      }

      const trialDays = plan.interval === "year" && (await trialEligible({ ...user, stripeCustomerId: customerId }, stripe)) ? annualTrialDays() : 0;
      const origin = returnOrigin(req);
      const session = await stripe.checkout.sessions.create({
        customer: customerId,
        mode: "subscription",
        line_items: [{ price: priceId, quantity: 1 }],
        allow_promotion_codes: true,
        automatic_tax: { enabled: process.env.STRIPE_AUTOMATIC_TAX === "true" },
        ...(process.env.STRIPE_AUTOMATIC_TAX === "true" ? { customer_update: { address: "auto" as const } } : {}),
        subscription_data: {
          metadata: { userId: user.id.toString(), tier: plan.tier, plan: plan.id },
          ...(trialDays > 0 ? { trial_period_days: trialDays } : {}),
        },
        success_url: `${origin}/?upgrade=success`,
        cancel_url: `${origin}/upgrade?canceled=true`,
        metadata: { userId: user.id.toString(), tier: plan.tier, plan: plan.id },
      });

      res.json({ sessionId: session.id, url: session.url });
    } catch (error: any) {
      logger.error("Stripe checkout error", error);
      res.status(502).json({ error: "Stripe couldn't start checkout. No payment was taken. Please try again.", code: "stripe_error" });
    }
  });

  /**
   * Manage billing: opens a Stripe customer-portal session (change plan, update
   * the card, see invoices, cancel). Optional STRIPE_PORTAL_CONFIGURATION_ID picks
   * a portal configuration; otherwise Stripe's default one is used. Without
   * Stripe, or for an account that never subscribed, it answers with a clear
   * message and a code so the page can fall back to email.
   */
  app.post("/api/billing/portal", requireAuth, async (req, res) => {
    if (!stripe) {
      return res.status(503).json({ error: "Billing isn't available right now.", code: "billing_not_configured" });
    }
    const customerId = req.user?.stripeCustomerId;
    if (!customerId) {
      return res.status(409).json({ error: "There's no paid plan on this account yet, so there's no billing to manage.", code: "no_billing_account" });
    }
    try {
      const origin = returnOrigin(req);
      const session = await stripe.billingPortal.sessions.create({
        customer: customerId,
        return_url: `${origin}/settings`,
        ...(process.env.STRIPE_PORTAL_CONFIGURATION_ID ? { configuration: process.env.STRIPE_PORTAL_CONFIGURATION_ID } : {}),
      });
      res.json({ url: session.url });
    } catch (error: any) {
      logger.error("Stripe billing portal error", error);
      res.status(502).json({ error: "Stripe couldn't open billing just now. Please try again.", code: "stripe_error" });
    }
  });

  /**
   * Delete my account (App Store guideline 5.1.1(v); also on the web). Needs the
   * current password and confirm: "DELETE". Cancels an active subscription in
   * Stripe, deletes the account and its saved LUTs, drops beta membership,
   * and detaches past orders (kept for accounting, no longer linked to anyone).
   */
  app.post("/api/account/delete", requireAuth, async (req, res) => {
    const user = req.user!;
    const { password, confirm } = req.body ?? {};
    if (confirm !== "DELETE") return res.status(400).json({ error: "Type DELETE to confirm.", code: "confirm_required" });
    if (typeof password !== "string" || !(await comparePasswords(password, user.password))) {
      return res.status(401).json({ error: "That password isn't right.", code: "bad_password" });
    }
    try {
      const { storage } = await import("../core/storage");
      if (stripe && user.stripeSubscriptionId) {
        try { await stripe.subscriptions.cancel(user.stripeSubscriptionId); }
        catch (e) { logger.error("Account deletion: subscription cancel failed", e); }
      }
      const { purchaseStore, forgetLifetime } = await import("../features/commerce/store");
      const { betaStore, forgetBeta } = await import("../features/beta/store");
      await purchaseStore.detachUser(user.id);
      await betaStore.forgetUser(user.id);
      const { channelStore } = await import("../features/channels/store");
      await channelStore.detachUser(user.id).catch((e) => logger.error("Account deletion: channel data not cleared", e));
      const { referralStore } = await import("../features/referrals/store");
      await referralStore.detachUser(user.id).catch(() => {});
      const { emailStore } = await import("../features/email/sendStore");
      await emailStore.cancelPending({ userId: user.id }, "account deleted").catch(() => {});
      if (user.email) await emailStore.cancelPending({ email: user.email.toLowerCase() }, "account deleted").catch(() => {});
      await detachCommunityUser(user.id).catch((e) => logger.error("Account deletion: community data not cleared", e));
      await detachRollUser(user.id).catch((e) => logger.error("Account deletion: shared rolls not cleared", e));
      await detachRetentionUser(user.id).catch((e) => logger.error("Account deletion: active days not cleared", e));
      await storage.deleteUser(user.id);
      forgetLifetime(user.id);
      forgetBeta(user.id);
      req.logout(() => {
        req.session?.destroy(() => res.json({ deleted: true }));
      });
    } catch (error) {
      logger.error("Account deletion failed", error);
      res.status(500).json({ error: "We couldn't delete your account just now. Try again, or email support and we'll do it by hand." });
    }
  });

  // Subscriptions and one-time purchases (packs, Founder lifetime): webhook, checkout, downloads
  registerStripeWebhook(app, stripe);
  // "Give a month, get a month" (REFERRALS_ON=true): codes, rewards on a friend's first paid invoice, admin view
  registerReferralRoutes(app, stripe);
  registerCommerceRoutes(app, stripe);
  void warmPackCache();

  // Analyze image endpoint - supports both authenticated and unauthenticated access
  app.post("/api/analyze", async (req, res) => {
    try {
      const { imageData } = req.body;
      // Use authenticated user tier, or default to 'free' for unauthenticated requests
      const userTier = req.user?.tier || 'free';

      if (!imageData) {
        return res.status(400).json({ error: "No image data provided" });
      }

      // Validate base64 format
      if (!imageData.startsWith('data:image/')) {
        return res.status(400).json({ error: "Invalid image data format. Expected base64-encoded image." });
      }

      // Convert base64 to buffer
      let imageBuffer: Buffer;
      try {
        const base64Data = imageData.replace(/^data:image\/\w+;base64,/, "");
        imageBuffer = Buffer.from(base64Data, "base64");
        
        // Validate we have actual data
        if (imageBuffer.length === 0) {
          return res.status(400).json({ error: "Empty image data provided" });
        }
      } catch (error) {
        console.error("Base64 decode error:", error);
        return res.status(400).json({ error: "Failed to decode image data. Please ensure the image is properly formatted." });
      }

      // Validate buffer size based on tier (authenticated) or free tier (unauthenticated)
      const FILE_SIZE_LIMITS: Record<string, number> = {
        free: 10 * 1024 * 1024,     // 10MB
        plus: 50 * 1024 * 1024,     // 50MB
        pro: 100 * 1024 * 1024,     // 100MB
      };
      
      const maxSize = FILE_SIZE_LIMITS[userTier] || FILE_SIZE_LIMITS.free;
      const maxSizeMB = Math.floor(maxSize / (1024 * 1024));
      
      if (imageBuffer.length > maxSize) {
        const upgradeMsg = req.user 
          ? `Your ${userTier} tier allows up to ${maxSizeMB}MB.`
          : `Free tier allows up to ${maxSizeMB}MB. Sign up for larger file sizes.`;
        return res.status(400).json({ error: `Image too large. ${upgradeMsg}` });
      }

      // Validate image format before analysis
      try {
        const tempImage = sharp(imageBuffer, { failOn: 'none' });
        const metadata = await tempImage.metadata();
        
        if (!metadata.format) {
          return res.status(400).json({ error: "Unrecognized image format. Please upload a valid image file (PNG, JPEG, WEBP, etc.)." });
        }
        
        if (!metadata.width || !metadata.height) {
          return res.status(400).json({ error: "Invalid image: missing dimensions" });
        }
        
        if (metadata.width < 2 || metadata.height < 2) {
          return res.status(400).json({ error: "Image too small: minimum size is 2x2 pixels for color analysis" });
        }
      } catch (validationError) {
        console.error("Image validation error:", validationError);
        return res.status(400).json({ error: "Invalid or corrupted image file. Please try a different image." });
      }

      // Analyze the image
      const analysis = await analyzeImage(imageBuffer);

      res.json(analysis);
    } catch (error) {
      console.error("Analysis error:", error);
      const message = error instanceof Error ? error.message : "Failed to analyze image";
      // Return 400 for client errors, 500 for server errors
      const statusCode = error instanceof Error && error.message.includes("Image") ? 400 : 500;
      res.status(statusCode).json({ error: message });
    }
  });

  // Generate preview with LUT applied
  // Unified preview endpoint. Two modes, both WYSIWYG:
  // - LUT-file mode ({ imageData, lutData, format }): applies the actual
  //   generated file content (used by the reference-footage gallery).
  // - Live mode ({ imageData, gridSize, intensity }): rebuilds the exact
  //   color-science map the download path uses (used pre-generation).
  app.post("/api/preview", async (req, res) => {
    try {
      const { imageData, gridSize, intensity, lutData, format } = req.body;

      if (!imageData || intensity === undefined) {
        return res.status(400).json({ error: "Missing required parameters: imageData and intensity are required" });
      }

      if (intensity < 0 || intensity > 100) {
        return res.status(400).json({ error: "Invalid intensity. Must be between 0 and 100" });
      }

      if (!lutData) {
        // Live mode needs a grid size to rebuild the identical map.
        const validGridSizes = ["17", "33", "65"];
        if (!validGridSizes.includes(String(gridSize))) {
          return res.status(400).json({ error: "Invalid grid size. Must be 17, 33, or 65" });
        }
      } else {
        // Slider-based presets have no LUT to apply — fail fast as a 400.
        const previewable = ["cube", "3dl", "lut", "look", "dctl"];
        if (!previewable.includes(String(format || "cube").replace(/^\./, "").toLowerCase())) {
          return res.status(400).json({
            error: "Previews render actual LUT files. This preset type needs its own editor to preview.",
          });
        }
      }

      // Convert base64 to buffer
      const base64Data = imageData.replace(/^data:image\/\w+;base64,/, "");
      const imageBuffer = Buffer.from(base64Data, "base64");

      // Validate image before processing (consistent with /api/analyze)
      try {
        const tempImage = sharp(imageBuffer, { failOn: 'none' });
        const metadata = await tempImage.metadata();
        if (!metadata.width || !metadata.height) {
          return res.status(400).json({ error: "Invalid image: missing dimensions" });
        }
        if (metadata.width < 2 || metadata.height < 2) {
          return res.status(400).json({ error: "Image too small: minimum size is 2x2 pixels" });
        }
      } catch (validationError) {
        console.error("Image validation error:", validationError);
        return res.status(400).json({ error: "Invalid or corrupted image data" });
      }

      // Render through the same code the downloads use — never the legacy path.
      const { applyLUTFileToImage, buildLivePreview } = await import("../features/lut/apply");
      const previewBuffer = lutData
        ? await applyLUTFileToImage(imageBuffer, lutData, String(format || "cube"), parseInt(intensity))
        : await buildLivePreview(imageBuffer, parseInt(gridSize), parseInt(intensity));

      // Return as base64
      const previewBase64 = `data:image/jpeg;base64,${previewBuffer.toString("base64")}`;
      res.json({ previewImage: previewBase64 });
    } catch (error) {
      console.error("Preview error:", error);
      const message = error instanceof Error ? error.message : "Failed to generate preview";
      res.status(500).json({ error: message });
    }
  });

  // Generate LUT endpoint
  app.post("/api/generate-lut", requireAuth, async (req, res) => {
    try {
      const validationResult = extendedLutGenerationSchema.safeParse(req.body);

      if (!validationResult.success) {
        logger.dev.error("Validation failed", validationResult.error);
        return res.status(400).json({ 
          error: "Invalid request", 
          details: validationResult.error 
        });
      }

      const { imageData, gridSize, intensity, format, precision, exportPreview } = validationResult.data;

      const userTier = normalizeTier(req.user!.tier);

      // Check usage limits (before tier validation, but after request validation)
      const usageCheck = await checkUsageLimit(req.user!);
      if (!usageCheck.allowed) {
        return res.status(403).json({
          error: usageCheck.reason,
          upgradeRequired: true,
          requiredTier: "plus",
          requiresPayment: usageCheck.requiresPayment || false,
          paymentAmount: usageCheck.paymentAmount,
          currentUsage: usageCheck.currentUsage,
          limit: usageCheck.limit
        });
      }

      // Tier validation for grid size
      if (!hasFeature(userTier, "gridSize", gridSize)) {
        return res.status(403).json({
          error: `Grid size ${gridSize}×${gridSize}×${gridSize} comes with Pro. Free and Plus build LUTs up to 33×33×33.`,
          upgradeRequired: true,
          requiredTier: "pro"
        });
      }

      // Tier validation for output format
      if (!hasFeature(userTier, "outputFormat", format)) {
        return res.status(403).json({
          error: `.${format} export comes with ${["3dl", "look"].includes(String(format).replace(/^\./, "")) ? "Plus" : "Pro"}. Free exports .cube.`,
          upgradeRequired: true,
          requiredTier: "pro"
        });
      }

      // Convert base64 to buffer
      const base64Data = imageData.replace(/^data:image\/\w+;base64,/, "");
      const imageBuffer = Buffer.from(base64Data, "base64");

      // Validate image before processing (consistent with /api/analyze)
      try {
        const tempImage = sharp(imageBuffer, { failOn: 'none' });
        const metadata = await tempImage.metadata();
        if (!metadata.width || !metadata.height) {
          return res.status(400).json({ error: "Invalid image: missing dimensions" });
        }
        if (metadata.width < 2 || metadata.height < 2) {
          return res.status(400).json({ error: "Image too small: minimum size is 2x2 pixels" });
        }
      } catch (validationError) {
        console.error("Image validation error:", validationError);
        return res.status(400).json({ error: "Invalid or corrupted image data" });
      }

      // Generate LUT from image analysis (no manual controls)
      // Normalize the requested format to a dotted extension (".cube", ".dctl", ...).
      // The schema already provides a leading dot, but we accept both shapes.
      const requestedFormat = (format.startsWith(".") ? format : `.${format}`) as
        | ".cube" | ".3dl" | ".lut" | ".look" | ".xmp" | ".dctl";

      const dctlError = dctlGridError(requestedFormat, gridSize);
      if (dctlError) {
        return res.status(400).json({ error: dctlError, maxGrid: 33, format: "dctl" });
      }

      // Optional seed for reproducibility; defaults to the deterministic pipeline seed.
      const parsedSeed = parseInt((req.body as any)?.seed, 10);
      const seed = Number.isFinite(parsedSeed) ? parsedSeed : DEFAULT_SEED;

      // Look Lab engine (shared with Develop's "Analyze a look"): transfers the
      // reference's rendering, not its content. engine=legacy keeps the old
      // cluster-based generator for API callers that rely on it.
      const useLegacy = (req.body as any)?.engine === "legacy";
      const look = useLegacy ? null : await buildLookFromReferences({
        images: [{ name: "reference", data: imageBuffer }],
        gridSize: parseInt(gridSize), format: requestedFormat, precision, intensity,
      });
      const lutData = look ? look.lutData : await generateLUT(
        imageBuffer,
        parseInt(gridSize),
        intensity,
        requestedFormat,
        undefined, // No advanced controls - extract from image
        precision,
        undefined,
        seed
      );

      const timestamp = new Date().toISOString().split("T")[0];
      const formatExt = format.replace(/^\./, ''); // Remove leading dot
      console.log(`[DEBUG] Creating filename with gridSize: ${gridSize}, format: ${formatExt}`);
      const filename = `color_grade_${timestamp}_${gridSize}x${gridSize}x${gridSize}.${formatExt}`;
      console.log(`[DEBUG] Generated filename: ${filename}`);

      // Generate preview image if requested
      let previewData: string | undefined;
      if (exportPreview) {
        if (look) {
          // Intensity is already baked into the look's map
          const previewBuffer = await applyLUTToImage(imageBuffer, lutPointsToMap(look.lutMap, parseInt(gridSize)), parseInt(gridSize), 100);
          previewData = `data:image/jpeg;base64,${previewBuffer.toString("base64")}`;
        } else {
          const { getLUTMap } = await import("../features/lut/generator");
          const lutMap = await getLUTMap(imageBuffer, parseInt(gridSize));
          const previewBuffer = await applyLUTToImage(imageBuffer, lutMap, parseInt(gridSize), intensity);
          previewData = `data:image/jpeg;base64,${previewBuffer.toString("base64")}`;
        }
      }

      // Increment usage counter only after successful generation
      await incrementUsage(req.user!.id);

      // Send email with LUT file attachment (async, don't wait)
      if (req.user!.email) {
        sendLutEmail({
          to: req.user!.email,
          lutData,
          filename,
          format,
          gridSize: `${gridSize}×${gridSize}×${gridSize}`,
        }).catch(error => {
          console.error('Failed to send LUT email (non-blocking):', error);
        });
      }

      res.json({
        lutData,
        filename,
        format,
        gridSize,
        previewData,
        ...(look ? { traits: look.traits, texture: look.texture, report: look.report } : {}),
      });
    } catch (error) {
      console.error("LUT generation error:", error);
      res.status(500).json({ error: "Failed to generate LUT" });
    }
  });

  // Generate a LUT from a video clip: samples frames across the clip and merges them.
  app.post("/api/generate-video-lut", requireAuth, upload.single("video"), async (req, res) => {
    try {
      const file = req.file;
      if (!file) {
        return res.status(400).json({ error: "No video uploaded" });
      }
      if (!file.mimetype.startsWith("video/")) {
        return res.status(400).json({ error: "Uploaded file is not a video" });
      }

      const gridSize = String(req.body.gridSize || "33") as "17" | "33" | "65";
      const intensity = parseInt(req.body.intensity ?? "100", 10);
      const rawFormat = String(req.body.format || ".cube");
      const format = (rawFormat.startsWith(".") ? rawFormat : `.${rawFormat}`) as
        | ".cube" | ".3dl" | ".lut" | ".look" | ".xmp" | ".dctl";
      const precision = String(req.body.precision || "10");
      const exportPreview =
        req.body.exportPreview === "true" || req.body.exportPreview === true;
      const frameCount = parseInt(req.body.frameCount ?? "8", 10);

      if (!["17", "33", "65"].includes(gridSize)) {
        return res.status(400).json({ error: "Invalid grid size" });
      }
      if (!Number.isFinite(intensity) || intensity < 0 || intensity > 100) {
        return res.status(400).json({ error: "Invalid intensity" });
      }

      const dctlError = dctlGridError(format, gridSize);
      if (dctlError) {
        return res.status(400).json({ error: dctlError, maxGrid: 33, format: "dctl" });
      }

      const userTier = normalizeTier(req.user!.tier);

      // Video-to-LUT is a paid feature (Plus and above).
      if (userTier === "free") {
        return res.status(403).json({
          error: "Video-to-LUT comes with Plus or Pro.",
          upgradeRequired: true,
          requiredTier: "plus",
        });
      }

      const usageCheck = await checkUsageLimit(req.user!);
      if (!usageCheck.allowed) {
        return res.status(403).json({
          error: usageCheck.reason,
          upgradeRequired: true,
          requiredTier: "plus",
          requiresPayment: usageCheck.requiresPayment || false,
        });
      }

      if (!hasFeature(userTier, "gridSize", gridSize)) {
        return res.status(403).json({
          error: `Grid size ${gridSize} requires a higher tier.`,
          upgradeRequired: true,
          requiredTier: "pro",
        });
      }

      if (!hasFeature(userTier, "outputFormat", format)) {
        return res.status(403).json({
          error: `Export format ${format} requires a higher tier.`,
          upgradeRequired: true,
          requiredTier: "pro",
        });
      }

      const parsedVideoSeed = parseInt(req.body.seed, 10);
      const videoSeed = Number.isFinite(parsedVideoSeed) ? parsedVideoSeed : DEFAULT_SEED;

      if (req.body.engine !== "legacy") {
        const look = await buildLookFromReferences({
          videos: [{ name: file.originalname || "clip", data: file.buffer }],
          gridSize: parseInt(gridSize), format, precision, intensity,
          framesPerVideo: Math.max(8, Math.min(48, Number.isFinite(frameCount) ? frameCount * 3 : 24)),
        });
        await incrementUsage(req.user!.id);
        const ts = new Date().toISOString().split("T")[0];
        return res.json({
          lutData: look.lutData,
          filename: `video_grade_${ts}_${gridSize}x${gridSize}x${gridSize}.${format.replace(/^\./, "")}`,
          format, gridSize,
          previewData: look.samples[0],
          frameCount: look.used,
          traits: look.traits, texture: look.texture, report: look.report, samples: look.samples,
        });
      }

      const result = await generateVideoLUT(
        file.buffer,
        parseInt(gridSize),
        intensity,
        format,
        undefined,
        precision,
        { frameCount, seed: videoSeed }
      );

      const timestamp = new Date().toISOString().split("T")[0];
      const formatExt = format.replace(/^\./, "");
      const filename = `video_grade_${timestamp}_${gridSize}x${gridSize}x${gridSize}.${formatExt}`;

      let previewData: string | undefined;
      if (exportPreview) {
        // The merged map already has intensity baked in — apply at 100% here
        // so the preview matches the exported file instead of doubling it.
        const previewBuffer = await applyLUTToImage(
          result.sampleFrame,
          lutPointsToMap(result.lutMap, parseInt(gridSize)),
          parseInt(gridSize),
          100
        );
        previewData = `data:image/jpeg;base64,${previewBuffer.toString("base64")}`;
      }

      await incrementUsage(req.user!.id);

      res.json({
        lutData: result.lutData,
        filename,
        format,
        gridSize,
        previewData,
        frameCount: result.frameCount,
        durationSec: result.durationSec,
      });
    } catch (error) {
      console.error("Video LUT generation error:", error);
      res.status(500).json({ error: "Failed to generate LUT from video" });
    }
  });

  // Look Lab: several reference images and/or videos -> one look (and LUT).
  // Optional "target" photo matches the look to that shot; otherwise the LUT is
  // built for any footage.
  app.post(
    "/api/look-lab",
    requireAuth,
    upload.fields([{ name: "references", maxCount: 30 }, { name: "target", maxCount: 1 }]),
    async (req, res) => {
      try {
        const files = req.files as { references?: Express.Multer.File[]; target?: Express.Multer.File[] } | undefined;
        const refs = files?.references ?? [];
        if (!refs.length) return res.status(400).json({ error: "Add at least one reference image or video." });
        const gridSize = String(req.body.gridSize || "33");
        if (!["17", "33", "65"].includes(gridSize)) return res.status(400).json({ error: "Invalid grid size" });
        const rawFormat = String(req.body.format || ".cube");
        const format = (rawFormat.startsWith(".") ? rawFormat : `.${rawFormat}`) as ".cube" | ".3dl" | ".lut" | ".look" | ".xmp" | ".dctl";
        const intensity = parseInt(req.body.intensity ?? "100", 10);
        if (!Number.isFinite(intensity) || intensity < 0 || intensity > 100) return res.status(400).json({ error: "Invalid intensity" });
        const userTier = normalizeTier(req.user!.tier);
        const isVideo = (f: Express.Multer.File) => f.mimetype.startsWith("video/") || /\.(mp4|mov|avi|webm|mkv)$/i.test(f.originalname);
        const videos = refs.filter(isVideo);
        const images = refs.filter(f => !isVideo(f));
        if (videos.length && userTier === "free") {
          return res.status(403).json({ error: "Reference videos need the Plus plan or higher. Reference images are free.", upgradeRequired: true, requiredTier: "plus" });
        }
        if (!hasFeature(userTier, "gridSize", gridSize)) {
          return res.status(403).json({ error: `Grid size ${gridSize} requires a higher tier.`, upgradeRequired: true, requiredTier: "pro" });
        }
        if (!hasFeature(userTier, "outputFormat", format)) {
          return res.status(403).json({ error: `Export format ${format} requires a higher tier.`, upgradeRequired: true, requiredTier: "pro" });
        }
        const usageCheck = await checkUsageLimit(req.user!);
        if (!usageCheck.allowed) {
          return res.status(403).json({ error: usageCheck.reason, upgradeRequired: true, requiredTier: "plus", requiresPayment: usageCheck.requiresPayment || false });
        }
        const look = await buildLookFromReferences({
          images: images.map(f => ({ name: f.originalname, data: f.buffer })),
          videos: videos.map(f => ({ name: f.originalname, data: f.buffer })),
          target: files?.target?.[0]?.buffer,
          gridSize: parseInt(gridSize), format, precision: String(req.body.precision || "10"), intensity,
          title: typeof req.body.title === "string" && req.body.title.trim() ? req.body.title.trim().slice(0, 80) : "Kinora Look",
        });
        await incrementUsage(req.user!.id);
        const ts = new Date().toISOString().split("T")[0];
        res.json({
          lutData: look.lutData,
          filename: `kinora_look_${ts}_${gridSize}.${format.replace(/^\./, "")}`,
          format, gridSize,
          traits: look.traits, texture: look.texture, report: look.report, used: look.used, samples: look.samples,
        });
      } catch (error) {
        console.error("Look Lab error:", error);
        const msg = error instanceof Error ? error.message : "";
        res.status(/references|reference/.test(msg) ? 400 : 500).json({ error: /references|reference/.test(msg) ? msg : "Couldn't build the look. Try other references." });
      }
    },
  );

  // Generate a LUT from a before/after frame pair: solve the exact mapping
  // between the ungraded frame and the graded grade of the same frame.
  app.post(
    "/api/generate-paired-lut",
    requireAuth,
    upload.fields([
      { name: "before", maxCount: 1 },
      { name: "after", maxCount: 1 },
    ]),
    async (req, res) => {
      try {
        const files = req.files as
          | { before?: Express.Multer.File[]; after?: Express.Multer.File[] }
          | undefined;
        const beforeFile = files?.before?.[0];
        const afterFile = files?.after?.[0];
        if (!beforeFile || !afterFile) {
          return res.status(400).json({
            error: "Upload both frames: the ungraded 'before' and the graded 'after' of the same shot.",
          });
        }
        if (!beforeFile.mimetype.startsWith("image/") || !afterFile.mimetype.startsWith("image/")) {
          return res.status(400).json({ error: "Both pair files must be images" });
        }

        const gridSize = String(req.body.gridSize || "33") as "17" | "33" | "65";
        const intensity = parseInt(req.body.intensity ?? "100", 10);
        const rawFormat = String(req.body.format || ".cube");
        const format = (rawFormat.startsWith(".") ? rawFormat : `.${rawFormat}`) as
          | ".cube" | ".3dl" | ".lut" | ".look" | ".xmp" | ".dctl";
        const precision = String(req.body.precision || "10");
        const exportPreview =
          req.body.exportPreview === "true" || req.body.exportPreview === true;

        if (!["17", "33", "65"].includes(gridSize)) {
          return res.status(400).json({ error: "Invalid grid size" });
        }
        if (!Number.isFinite(intensity) || intensity < 0 || intensity > 100) {
          return res.status(400).json({ error: "Invalid intensity" });
        }

        const dctlError = dctlGridError(format, gridSize);
        if (dctlError) {
          return res.status(400).json({ error: dctlError, maxGrid: 33, format: "dctl" });
        }

        const userTier = normalizeTier(req.user!.tier);

        // Paired extraction is a paid feature (Plus and above).
        if (userTier === "free") {
          return res.status(403).json({
            error: "Before/after extraction comes with Plus or Pro.",
            upgradeRequired: true,
            requiredTier: "plus",
          });
        }

        const usageCheck = await checkUsageLimit(req.user!);
        if (!usageCheck.allowed) {
          return res.status(403).json({
            error: usageCheck.reason,
            upgradeRequired: true,
            requiredTier: "plus",
            requiresPayment: usageCheck.requiresPayment || false,
          });
        }

        if (!hasFeature(userTier, "gridSize", gridSize)) {
          return res.status(403).json({
            error: `Grid size ${gridSize} requires a higher tier.`,
            upgradeRequired: true,
            requiredTier: "pro",
          });
        }

        if (!hasFeature(userTier, "outputFormat", format)) {
          return res.status(403).json({
            error: `Export format ${format} requires a higher tier.`,
            upgradeRequired: true,
            requiredTier: "pro",
          });
        }

        const result = await generatePairedLUT(
          beforeFile.buffer,
          afterFile.buffer,
          parseInt(gridSize),
          intensity,
          format,
          precision
        );

        const timestamp = new Date().toISOString().split("T")[0];
        const formatExt = format.replace(/^\./, "");
        const filename = `pair_grade_${timestamp}_${gridSize}x${gridSize}x${gridSize}.${formatExt}`;

        let previewData: string | undefined;
        if (exportPreview) {
          // The solved map already has intensity baked in — preview at 100%.
          const previewBuffer = await applyLUTToImage(
            result.previewSource,
            lutPointsToMap(result.map, parseInt(gridSize)),
            parseInt(gridSize),
            100
          );
          previewData = `data:image/jpeg;base64,${previewBuffer.toString("base64")}`;
        }

        await incrementUsage(req.user!.id);

        res.json({
          lutData: result.lutData,
          filename,
          format,
          gridSize,
          previewData,
          sourcePreview: `data:image/jpeg;base64,${result.previewSource.toString("base64")}`,
          fidelity: {
            coverage: result.coverage,
            meanDeltaE: result.meanDeltaE,
            maxDeltaE: result.maxDeltaE,
          },
        });
      } catch (error) {
        console.error("Paired LUT generation error:", error);
        res.status(500).json({ error: "Failed to solve LUT from frame pair" });
      }
    }
  );

  // Batch preview endpoint
  app.post("/api/batch-preview", async (req, res) => {
    try {
      const { images, gridSize, intensity, advancedControls } = req.body;

      if (!images || !Array.isArray(images) || images.length === 0) {
        return res.status(400).json({ error: "No images provided" });
      }

      const controls = advancedControls;

      // Process each image
      const previews = await Promise.all(
        images.map(async (img: any) => {
          try {
            const base64Data = img.imageData.replace(/^data:image\/\w+;base64,/, "");
            const imageBuffer = Buffer.from(base64Data, "base64");

            // Get or create LUT map
            const cacheKey = `${img.id}_${gridSize}_${JSON.stringify(controls)}`;
            let lutData = lutCache.get(cacheKey);

            if (!lutData) {
              const { getLUTMap } = await import("../features/lut/generator");
              const lutMap = await getLUTMap(imageBuffer, parseInt(gridSize), controls);
              lutData = { map: lutMap, gridSize: parseInt(gridSize) };
              lutCache.set(cacheKey, lutData);
            }

            // Apply LUT to create preview
            const previewBuffer = await applyLUTToImage(
              imageBuffer,
              lutData.map,
              lutData.gridSize,
              parseInt(intensity)
            );

            return {
              id: img.id,
              previewData: `data:image/jpeg;base64,${previewBuffer.toString("base64")}`,
            };
          } catch (error) {
            console.error(`Preview error for image ${img.id}:`, error);
            return {
              id: img.id,
              previewData: img.imageData, // fallback to original
            };
          }
        })
      );

      res.json({ previews });
    } catch (error) {
      console.error("Batch preview error:", error);
      res.status(500).json({ error: "Failed to generate batch previews" });
    }
  });

  // Batch download endpoint
  app.post("/api/batch-download", requireAuth, async (req, res) => {
    try {
      const validationResult = batchLutRequestSchema.safeParse(req.body);

      if (!validationResult.success) {
        return res.status(400).json({ 
          error: "Invalid request", 
          details: validationResult.error 
        });
      }

      const { images, gridSize, intensity, format, advancedControls, precision, exportPreview } = validationResult.data;

      const userTier = normalizeTier(req.user!.tier);

      // Tier validation for grid size
      if (!hasFeature(userTier, "gridSize", gridSize)) {
        return res.status(403).json({
          error: `Grid size ${gridSize}×${gridSize}×${gridSize} comes with Pro. Free and Plus build LUTs up to 33×33×33.`,
          upgradeRequired: true,
          requiredTier: "pro"
        });
      }

      // Tier validation for output format
      if (!hasFeature(userTier, "outputFormat", format)) {
        return res.status(403).json({
          error: `.${format} export comes with ${["3dl", "look"].includes(String(format).replace(/^\./, "")) ? "Plus" : "Pro"}. Free exports .cube.`,
          upgradeRequired: true,
          requiredTier: "pro"
        });
      }

      const controls = advancedControls;

      const zip = new JSZip();
      const timestamp = new Date().toISOString().split("T")[0];

      // Generate LUT for each image
      await Promise.all(
        images.map(async (img, index) => {
          try {
            const base64Data = img.imageData.replace(/^data:image\/\w+;base64,/, "");
            const imageBuffer = Buffer.from(base64Data, "base64");

            const requestedFormat = (format.startsWith(".") ? format : `.${format}`) as
              | ".cube" | ".3dl" | ".lut" | ".look" | ".xmp" | ".dctl";

            const lutData = await generateLUT(
              imageBuffer,
              parseInt(gridSize),
              intensity,
              requestedFormat,
              controls,
              precision
            );

            const imageName = img.name.replace(/\.[^/.]+$/, ""); // Remove extension
            const filename = `${imageName}_${timestamp}.${format}`;
            zip.file(filename, lutData);

            // Add preview image if requested
            if (exportPreview) {
              const { getLUTMap } = await import("../features/lut/generator");
              const lutMap = await getLUTMap(imageBuffer, parseInt(gridSize), controls);
              const previewBuffer = await applyLUTToImage(imageBuffer, lutMap, parseInt(gridSize), intensity);
              const previewFilename = `${imageName}_${timestamp}_preview.jpg`;
              zip.file(previewFilename, previewBuffer);
            }
          } catch (error) {
            console.error(`LUT generation error for image ${img.id}:`, error);
          }
        })
      );

      // Generate ZIP file
      const zipBuffer = await zip.generateAsync({ type: "nodebuffer" });

      // Send ZIP file
      res.setHeader("Content-Type", "application/zip");
      res.setHeader("Content-Disposition", `attachment; filename="lut_batch_${timestamp}.zip"`);
      res.send(zipBuffer);
    } catch (error) {
      console.error("Batch download error:", error);
      res.status(500).json({ error: "Failed to generate batch download" });
    }
  });

  // Parse LUT file endpoint
  app.post("/api/lut/parse", upload.single("file"), async (req, res) => {
    try {
      if (!req.file) {
        return res.status(400).json({ error: "No file uploaded" });
      }

      const content = req.file.buffer.toString('utf-8');
      const format = req.body.format as 'cube' | '3dl' | undefined;
      
      const parsed = parseLUT(content, format);

      res.json({
        success: parsed.errors.length === 0,
        format: parsed.format,
        size: parsed.lut.size,
        title: parsed.lut.title,
        errors: parsed.errors,
        warnings: parsed.warnings,
        dataPoints: parsed.lut.data.length
      });
    } catch (error) {
      console.error("LUT parse error:", error);
      res.status(500).json({ error: "Failed to parse LUT file" });
    }
  });

  // Convert LUT format endpoint
  app.post("/api/lut/convert", requireAuth, dynamicRateLimiter, upload.single("file"), async (req, res) => {
    try {
      if (!req.file) {
        return res.status(400).json({ error: "No file uploaded" });
      }

      const content = req.file.buffer.toString('utf-8');
      const sourceFormat = req.body.sourceFormat as 'cube' | '3dl' | 'lut' | undefined;
      // Normalize target format (remove leading dot if present)
      const targetFormatRaw = req.body.targetFormat;
      const targetFormat = (targetFormatRaw?.startsWith('.') 
        ? targetFormatRaw.substring(1) 
        : targetFormatRaw) as 'cube' | '3dl' | 'lut';
      const gridSize = req.body.gridSize ? parseInt(req.body.gridSize) : undefined;

      if (!targetFormat || !['cube', '3dl', 'lut'].includes(targetFormat)) {
        return res.status(400).json({ error: "Target format required (cube, 3dl, or lut)" });
      }

      // Parse source LUT first to detect actual format
      const parsed = parseLUT(content, sourceFormat);

      if (parsed.errors.length > 0) {
        return res.status(400).json({
          error: "Invalid LUT file",
          details: parsed.errors
        });
      }

      // Tier validation for conversion direction
      const userTier = normalizeTier(req.user!.tier);
      // Normalize format strings by adding dot prefix if not present
      const actualSourceFormat = parsed.format.startsWith('.') ? parsed.format : `.${parsed.format}`;
      const normalizedTargetFormat = targetFormat.startsWith('.') ? targetFormat : `.${targetFormat}`;
      if (!canConvert(userTier, actualSourceFormat, normalizedTargetFormat)) {
        // Provide tier-specific error messages
        let errorMsg = `Converting .${actualSourceFormat} → .${targetFormat} is not available for your tier.`;
        if (userTier === "free") {
          errorMsg = `Free tier can convert any LUT format (.cube, .3dl, .lut, .look) TO .cube format only. To convert TO other formats, upgrade to Plus ($4.99/mo).`;
        } else if (userTier === "plus") {
          errorMsg = `Plus converts between .cube, .3dl and .look. To convert to or from .lut, upgrade to Pro ($9.99/mo).`;
        }
        
        return res.status(403).json({
          error: errorMsg,
          upgradeRequired: true,
          requiredTier: userTier === "free" ? "plus" : "pro"
        });
      }

      // Backend tier validation for grid size resampling (Pro feature)
      if (gridSize) {
        const { hasTier } = await import("../middleware/tierGuard");
        if (!hasTier(userTier, "pro")) {
          return res.status(403).json({
            error: "Grid size resampling requires Pro tier",
            upgradeRequired: true,
            requiredTier: "pro"
          });
        }

        // Validate grid size values
        if (![17, 33, 65].includes(gridSize)) {
          return res.status(400).json({ error: "Invalid grid size. Must be 17, 33, or 65" });
        }
      }

      // Convert to target format with optional grid size resampling
      const converted = convertLUT(parsed, targetFormat, gridSize);

      // Note: LUT conversion is UNLIMITED and does NOT count against monthly Image-to-LUT generation limit
      // Usage tracking (incrementUsage) is only for Image-to-LUT generation endpoint

      // Generate filename
      const originalName = req.file.originalname.replace(/\.[^/.]+$/, "");
      const timestamp = new Date().toISOString().split("T")[0];
      const gridSuffix = gridSize ? `_${gridSize}` : "";
      const filename = `${originalName}_converted${gridSuffix}_${timestamp}.${targetFormat}`;

      // Send as download
      res.setHeader("Content-Type", "text/plain");
      res.setHeader("Content-Disposition", `attachment; filename="${filename}"`);
      res.send(converted);
    } catch (error) {
      console.error("LUT conversion error:", error);
      res.status(500).json({ error: "Failed to convert LUT file" });
    }
  });

  // Analyze LUT quality endpoint
  app.post("/api/lut/analyze", requireAuth, upload.single("file"), async (req, res) => {
    try {
      if (!req.file) {
        return res.status(400).json({ error: "No file uploaded" });
      }

      const content = req.file.buffer.toString('utf-8');
      const format = req.body.format as 'cube' | '3dl' | undefined;
      
      const parsed = parseLUT(content, format);

      if (parsed.errors.length > 0) {
        return res.status(400).json({
          error: "Invalid LUT file",
          details: parsed.errors
        });
      }

      // Check tier for full analysis (Pro feature)
      const userTier = normalizeTier(req.user!.tier);
      const { hasTier } = await import("../middleware/tierGuard");
      const hasFullAccess = hasTier(userTier, "pro");

      // Guard against empty LUTs
      if (parsed.lut.data.length === 0) {
        return res.status(400).json({
          error: "Invalid LUT file: no data points found"
        });
      }

      // Analyze quality issues
      const analysis = {
        format: parsed.format,
        size: parsed.lut.size,
        title: parsed.lut.title,
        totalPoints: parsed.lut.data.length,
        errors: parsed.errors,
        warnings: parsed.warnings,
        quality: {
          score: 0, // 0-100 quality score
          hasInvalidPoints: false,
          outOfRangeCount: 0,
          bandingDetected: false,
          bandingScore: 0,
          maxValue: 0,
          minValue: 1,
          avgValue: 0,
          rgbStats: {
            red: { min: 1, max: 0, avg: 0 },
            green: { min: 1, max: 0, avg: 0 },
            blue: { min: 1, max: 0, avg: 0 }
          }
        },
        fullAnalysis: hasFullAccess
      };

      // Check for invalid points and out-of-range values
      let sum = 0;
      let rSum = 0, gSum = 0, bSum = 0;
      
      for (const [r, g, b] of parsed.lut.data) {
        const values = [r, g, b];
        
        // Overall stats
        for (const v of values) {
          sum += v;
          
          if (v < 0 || v > 1) {
            analysis.quality.hasInvalidPoints = true;
            analysis.quality.outOfRangeCount++;
          }
          
          if (v > analysis.quality.maxValue) {
            analysis.quality.maxValue = v;
          }
          if (v < analysis.quality.minValue) {
            analysis.quality.minValue = v;
          }
        }

        // Per-channel stats (Pro feature)
        if (hasFullAccess) {
          rSum += r;
          gSum += g;
          bSum += b;

          if (r > analysis.quality.rgbStats.red.max) analysis.quality.rgbStats.red.max = r;
          if (r < analysis.quality.rgbStats.red.min) analysis.quality.rgbStats.red.min = r;
          
          if (g > analysis.quality.rgbStats.green.max) analysis.quality.rgbStats.green.max = g;
          if (g < analysis.quality.rgbStats.green.min) analysis.quality.rgbStats.green.min = g;
          
          if (b > analysis.quality.rgbStats.blue.max) analysis.quality.rgbStats.blue.max = b;
          if (b < analysis.quality.rgbStats.blue.min) analysis.quality.rgbStats.blue.min = b;
        }
      }

      analysis.quality.avgValue = sum / (parsed.lut.data.length * 3);

      if (hasFullAccess) {
        analysis.quality.rgbStats.red.avg = rSum / parsed.lut.data.length;
        analysis.quality.rgbStats.green.avg = gSum / parsed.lut.data.length;
        analysis.quality.rgbStats.blue.avg = bSum / parsed.lut.data.length;
      }

      // Banding detection: check for repeated consecutive values
      let bandingScore = 0;
      for (let i = 1; i < parsed.lut.data.length; i++) {
        const prev = parsed.lut.data[i - 1];
        const curr = parsed.lut.data[i];
        
        if (
          Math.abs(prev[0] - curr[0]) < 0.001 &&
          Math.abs(prev[1] - curr[1]) < 0.001 &&
          Math.abs(prev[2] - curr[2]) < 0.001
        ) {
          bandingScore++;
        }
      }
      
      analysis.quality.bandingScore = bandingScore;
      // If more than 10% of consecutive points are identical, consider it banding
      analysis.quality.bandingDetected = bandingScore > parsed.lut.data.length * 0.1;

      // Calculate overall quality score (0-100)
      let qualityScore = 100;
      
      // Deduct points for out-of-range values (up to -30 points)
      const outOfRangeRatio = analysis.quality.outOfRangeCount / (parsed.lut.data.length * 3);
      qualityScore -= Math.min(30, outOfRangeRatio * 100);
      
      // Deduct points for banding (up to -40 points)
      const bandingRatio = bandingScore / parsed.lut.data.length;
      qualityScore -= Math.min(40, bandingRatio * 200);
      
      // Deduct points for parsing errors/warnings (up to -30 points)
      qualityScore -= Math.min(30, (parsed.errors.length + parsed.warnings.length) * 10);
      
      analysis.quality.score = Math.max(0, Math.round(qualityScore));

      // Free tier only gets basic preview
      if (!hasFullAccess) {
        res.json({
          ...analysis,
          quality: {
            ...analysis.quality,
            rgbStats: undefined
          },
          upgradeMessage: "Upgrade to Pro for full RGB statistics and detailed analysis"
        });
      } else {
        res.json(analysis);
      }
    } catch (error) {
      console.error("LUT analysis error:", error);
      res.status(500).json({ error: "Failed to analyze LUT file" });
    }
  });

  // Optimize LUT endpoint - clamp out-of-range values (Pro feature)
  app.post("/api/lut/optimize", requireAuth, upload.single("file"), async (req, res) => {
    try {
      if (!req.file) {
        return res.status(400).json({ error: "No file uploaded" });
      }

      // Tier check - Pro feature only
      const userTier = normalizeTier(req.user!.tier);
      const { hasTier } = await import("../middleware/tierGuard");
      
      if (!hasTier(userTier, "pro")) {
        return res.status(403).json({
          error: "LUT optimization requires Pro tier",
          upgradeRequired: true,
          requiredTier: "pro"
        });
      }

      const content = req.file.buffer.toString('utf-8');
      const sourceFormat = req.body.sourceFormat as 'cube' | '3dl' | 'lut' | undefined;
      
      const parsed = parseLUT(content, sourceFormat);

      if (parsed.errors.length > 0) {
        return res.status(400).json({
          error: "Invalid LUT file",
          details: parsed.errors
        });
      }

      // Normalize output format (remove leading dot if present, default to parsed format)
      const outputFormatRaw = req.body.outputFormat;
      const outputFormat = outputFormatRaw 
        ? (outputFormatRaw.startsWith('.') ? outputFormatRaw.substring(1) : outputFormatRaw) as 'cube' | '3dl' | 'lut'
        : parsed.format;

      // Validate output format
      if (!['cube', '3dl', 'lut'].includes(outputFormat)) {
        return res.status(400).json({ error: "Output format must be cube, 3dl, or lut" });
      }

      // Guard against empty LUTs
      if (parsed.lut.data.length === 0) {
        return res.status(400).json({
          error: "Invalid LUT file: no data points found"
        });
      }

      // Optimize: clamp all values to [0, 1] range and handle NaN/invalid values
      let clampedCount = 0;
      const optimizedData: [number, number, number][] = parsed.lut.data.map(([r, g, b]) => {
        // Replace NaN with 0
        const safeR = isNaN(r) ? 0 : r;
        const safeG = isNaN(g) ? 0 : g;
        const safeB = isNaN(b) ? 0 : b;
        
        const clampedR = Math.max(0, Math.min(1, safeR));
        const clampedG = Math.max(0, Math.min(1, safeG));
        const clampedB = Math.max(0, Math.min(1, safeB));
        
        if (clampedR !== r || clampedG !== g || clampedB !== b) {
          clampedCount++;
        }
        
        return [clampedR, clampedG, clampedB];
      });

      // Create optimized LUT object
      const optimizedLUT = {
        ...parsed.lut,
        data: optimizedData
      };

      // Convert to output format
      const optimized = convertLUT(
        { ...parsed, lut: optimizedLUT },
        outputFormat
      );

      // Generate filename
      const originalName = req.file.originalname.replace(/\.[^/.]+$/, "");
      const timestamp = new Date().toISOString().split("T")[0];
      const filename = `${originalName}_optimized_${timestamp}.${outputFormat}`;

      // Send response with stats
      res.setHeader("Content-Type", "text/plain");
      res.setHeader("Content-Disposition", `attachment; filename="${filename}"`);
      res.setHeader("X-Optimized-Points", clampedCount.toString());
      res.setHeader("X-Total-Points", parsed.lut.data.length.toString());
      res.send(optimized);
    } catch (error) {
      console.error("LUT optimization error:", error);
      res.status(500).json({ error: "Failed to optimize LUT file" });
    }
  });

  // Dashboard stats endpoint - returns usage and saved preset count
  app.get("/api/dashboard/stats", requireAuth, async (req, res) => {
    try {
      if (!req.user) {
        return res.status(401).json({ error: "Authentication required" });
      }

      const { storage } = await import("../core/storage");
      const savedPresets = await storage.getUserPresetCount(req.user.id);
      
      res.json({
        savedPresets,
      });
    } catch (error) {
      console.error("Dashboard stats error:", error);
      res.status(500).json({ error: "Failed to fetch dashboard stats" });
    }
  });

  // Preset Management Routes
  
  // Get user's saved presets
  app.get("/api/presets", requireAuth, async (req, res) => {
    try {
      if (!req.user) {
        return res.status(401).json({ error: "Authentication required" });
      }

      const { storage } = await import("../core/storage");
      const presets = await storage.getUserPresets(req.user.id);
      
      res.json(presets); // Return array directly for React Query
    } catch (error) {
      console.error("Get presets error:", error);
      res.status(500).json({ error: "Failed to fetch presets" });
    }
  });

  // Download a preset
  app.get("/api/presets/:id/download", requireAuth, async (req, res) => {
    try {
      if (!req.user) {
        return res.status(401).json({ error: "Authentication required" });
      }

      const presetId = parseInt(req.params.id);
      if (isNaN(presetId)) {
        return res.status(400).json({ error: "Invalid preset ID" });
      }

      const { storage } = await import("../core/storage");
      const preset = await storage.getPreset(presetId, req.user.id);
      
      if (!preset) {
        return res.status(404).json({ error: "Preset not found" });
      }

      // Send the LUT data as a downloadable file with proper MIME type
      const filename = `${preset.name.replace(/[^a-zA-Z0-9]/g, '_')}.${preset.format}`;
      
      // Determine MIME type based on format
      let contentType = 'text/plain';
      const format = preset.format.toLowerCase();
      
      if (format === 'cube' || format === '3dl') {
        contentType = 'text/plain';
      } else if (format === 'png') {
        contentType = 'image/png';
      } else if (format === 'jpg' || format === 'jpeg') {
        contentType = 'image/jpeg';
      } else if (format === 'mp4') {
        contentType = 'video/mp4';
      } else if (format === 'mov') {
        contentType = 'video/quicktime';
      } else if (format === 'avi') {
        contentType = 'video/x-msvideo';
      } else {
        contentType = 'application/octet-stream'; // Safe fallback for unknown formats
      }
      
      res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
      res.setHeader('Content-Type', contentType);
      res.send(preset.lutData);
    } catch (error) {
      console.error("Download preset error:", error);
      res.status(500).json({ error: "Failed to download preset" });
    }
  });

  // Save a new preset
  app.post("/api/presets", requireAuth, upload.single("file"), async (req, res) => {
    try {
      if (!req.file) {
        return res.status(400).json({ error: "No file uploaded" });
      }

      if (!req.user) {
        return res.status(401).json({ error: "Authentication required" });
      }

      const user = req.user;
      const { storage } = await import("../core/storage");
      const { getMaxPresets, canSaveMorePresets } = await import("@shared/tiers");
      
      // Check preset limit based on tier
      const userTier = normalizeTier(user.tier);
      const currentPresetCount = await storage.getUserPresetCount(user.id);
      
      if (!canSaveMorePresets(userTier, currentPresetCount)) {
        const limit = getMaxPresets(userTier);
        const requiredTier = userTier === "free" ? "plus" : "pro";
        const upgradeMessage = userTier === "free" 
          ? `You have saved ${limit} LUTs, the Free limit. Plus saves 30 and Pro saves unlimited.`
          : `You have saved ${limit} LUTs, the Plus limit. Pro saves unlimited.`;
          
        return res.status(403).json({
          error: upgradeMessage,
          upgradeRequired: true,
          limit,
          currentCount: currentPresetCount,
          requiredTier
        });
      }

      const name = req.body.name || `Preset ${new Date().toISOString()}`;
      const content = req.file.buffer.toString('utf-8');
      const format = req.body.format as 'cube' | '3dl' | undefined;
      
      const parsed = parseLUT(content, format);

      if (parsed.errors.length > 0) {
        return res.status(400).json({
          error: "Invalid LUT file",
          details: parsed.errors
        });
      }

      // Save to database
      const preset = await storage.createPreset({
        userId: user.id,
        name,
        description: req.body.description || null,
        lutData: content,
        format: parsed.format,
        isPublic: false,
      });

      res.json({
        message: "Preset saved successfully",
        preset: {
          id: preset.id,
          name: preset.name,
          format: preset.format,
          createdAt: preset.createdAt
        }
      });
    } catch (error) {
      console.error("Save preset error:", error);
      res.status(500).json({ error: "Failed to save preset" });
    }
  });

  // Delete a preset
  app.delete("/api/presets/:id", requireAuth, async (req, res) => {
    try {
      if (!req.user) {
        return res.status(401).json({ error: "Authentication required" });
      }

      const presetId = parseInt(req.params.id);
      if (isNaN(presetId)) {
        return res.status(400).json({ error: "Invalid preset ID" });
      }

      const { storage } = await import("../core/storage");
      const deleted = await storage.deletePreset(presetId, req.user.id);
      
      if (!deleted) {
        return res.status(404).json({ error: "Preset not found" });
      }

      res.json({ message: "Preset deleted successfully" });
    } catch (error) {
      console.error("Delete preset error:", error);
      res.status(500).json({ error: "Failed to delete preset" });
    }
  });

  // Update preset folder (Plus and above)
  app.patch("/api/presets/:id/folder", requireAuth, async (req, res) => {
    try {
      if (!req.user) {
        return res.status(401).json({ error: "Authentication required" });
      }

      // Folders come with Plus and above
      if (!tierAtLeast(req.user.tier, "plus")) {
        return res.status(403).json({ error: "Folders come with Plus or Pro" });
      }

      const presetId = parseInt(req.params.id);
      if (isNaN(presetId)) {
        return res.status(400).json({ error: "Invalid preset ID" });
      }

      const { folder } = req.body;
      if (folder !== null && typeof folder !== "string") {
        return res.status(400).json({ error: "Folder must be a string or null" });
      }

      const { storage } = await import("../core/storage");
      const updated = await storage.updatePresetFolder(presetId, req.user.id, folder || null);
      
      if (!updated) {
        return res.status(404).json({ error: "Preset not found" });
      }

      res.json({ 
        message: "Preset folder updated successfully",
        preset: updated
      });
    } catch (error) {
      console.error("Update preset folder error:", error);
      res.status(500).json({ error: "Failed to update preset folder" });
    }
  });

  // Upload avatar
  app.post("/api/profile/avatar", requireAuth, upload.single("avatar"), async (req, res) => {
    try {
      if (!req.user || !req.file) {
        return res.status(400).json({ error: "No file uploaded" });
      }

      // Resize and optimize avatar (200x200)
      const optimizedBuffer = await sharp(req.file.buffer)
        .resize(200, 200, { fit: 'cover', position: 'center' })
        .jpeg({ quality: 90 })
        .toBuffer();

      // Convert to base64 data URL for storage
      const avatarUrl = `data:image/jpeg;base64,${optimizedBuffer.toString('base64')}`;

      const { storage } = await import("../core/storage");
      await storage.updateUserProfile(req.user.id, { avatarUrl });

      res.json({ avatarUrl });
    } catch (error) {
      console.error("Avatar upload error:", error);
      res.status(500).json({ error: "Failed to upload avatar" });
    }
  });

  // Upload banner
  app.post("/api/profile/banner", requireAuth, upload.single("banner"), async (req, res) => {
    try {
      if (!req.user || !req.file) {
        return res.status(400).json({ error: "No file uploaded" });
      }

      // Resize and optimize banner (1200x300)
      const optimizedBuffer = await sharp(req.file.buffer)
        .resize(1200, 300, { fit: 'cover', position: 'center' })
        .jpeg({ quality: 85 })
        .toBuffer();

      // Convert to base64 data URL for storage
      const bannerUrl = `data:image/jpeg;base64,${optimizedBuffer.toString('base64')}`;

      const { storage } = await import("../core/storage");
      await storage.updateUserProfile(req.user.id, { bannerUrl });

      res.json({ bannerUrl });
    } catch (error) {
      console.error("Banner upload error:", error);
      res.status(500).json({ error: "Failed to upload banner" });
    }
  });

  // Update profile info
  app.patch("/api/profile", requireAuth, async (req, res) => {
    try {
      if (!req.user) {
        return res.status(401).json({ error: "Authentication required" });
      }

      const { bio, website, twitter, instagram, linkedin } = req.body;
      
      const updates: any = {};
      if (bio !== undefined) updates.bio = bio;
      if (website !== undefined) updates.website = website;
      if (twitter !== undefined) updates.twitter = twitter;
      if (instagram !== undefined) updates.instagram = instagram;
      if (linkedin !== undefined) updates.linkedin = linkedin;

      const { storage } = await import("../core/storage");
      await storage.updateUserProfile(req.user.id, updates);

      res.json({ message: "Profile updated successfully" });
    } catch (error) {
      console.error("Profile update error:", error);
      res.status(500).json({ error: "Failed to update profile" });
    }
  });

  // Get user profile by username
  app.get("/api/profile/:username", async (req, res) => {
    try {
      const { storage } = await import("../core/storage");
      const user = await storage.getUserByUsername(req.params.username);
      
      if (!user) {
        return res.status(404).json({ error: "User not found" });
      }

      // Return public profile data only
      res.json({
        username: user.username,
        tier: user.tier,
        avatarUrl: user.avatarUrl,
        bannerUrl: user.bannerUrl,
        bio: user.bio,
        website: user.website,
        twitter: user.twitter,
        instagram: user.instagram,
        linkedin: user.linkedin,
        createdAt: user.createdAt,
      });
    } catch (error) {
      console.error("Get profile error:", error);
      res.status(500).json({ error: "Failed to get profile" });
    }
  });

  // Editor Workflow Routes (Kinora LUTs across Resolve, Premiere, FCP, AE, Avid, CapCut)
  app.get("/api/workflows", async (_req, res) => {
    res.json({ workflows: EDITOR_WORKFLOWS, editors: EDITOR_TARGETS });
  });

  app.post("/api/workflows/recipe", async (req, res) => {
    try {
      const { editorId, lutFilename, intensity } = req.body ?? {};
      if (!editorId || !lutFilename) {
        return res.status(400).json({ error: "editorId and lutFilename are required" });
      }
      if (!EDITOR_TARGETS.some((e) => e.id === editorId)) {
        return res.status(404).json({ error: `Unknown editor: ${editorId}` });
      }
      const recipe = buildEditorRecipe(editorId, String(lutFilename), Number(intensity) || 100);
      res.json(recipe);
    } catch (error) {
      console.error("Workflow recipe error:", error);
      res.status(500).json({ error: "Failed to build recipe" });
    }
  });

  const httpServer = createServer(app);

  return httpServer;
}
