import fs from "node:fs";
import type { Express, Request, Response } from "express";
import rateLimit from "express-rate-limit";
import type Stripe from "stripe";
import {
  BILLING_PLANS, ONE_TIME, PRODUCT_IDS, canDownloadPack, isProductId, lifetimeStatus, normalizeTier,
  type ProductId, type TierType,
} from "@shared/tiers";
import { purchaseStore } from "./store";
import { fulfilCheckoutSession } from "./fulfil";
import { buildPacks, canBuild, fileStatus, isBuilding, packFile, pathOf } from "./packs";
import { presignPackDownload, r2Configured } from "./r2";
import { paymentHappened } from "../channels/hooks";
import { logger } from "../../utils/logger";
import { publicUrl } from "../../utils/site";
import { sendTrialEnding } from "../email/transactional";

/**
 * One-time purchases on the web: LUT packs and the Founder Pro lifetime deal.
 *
 *   GET  /api/shop                        products, which can be bought now, lifetime seats left, what you own
 *   POST /api/checkout/one-time           { product } -> Stripe Checkout (mode: payment) URL
 *   GET  /api/purchases/session/:id       success page: has this checkout been recorded? (fulfils from Stripe if the webhook is late)
 *   GET  /api/downloads                   your packs and their files
 *   GET  /api/downloads/:product/:file    one zip, after checking you own it (?check=1: just say if it would).
 *                                         With R2 configured: a 302 to a presigned R2 link (5-15 min); else streamed from PACKS_DIR.
 *   POST /api/stripe-webhook              subscriptions (plan changes) and one-time purchases
 *   POST /api/test/purchase               NODE_ENV=test only: record a purchase without Stripe
 */

/** Price ID for a product, reading older variable names too. */
export function priceIdFor(product: ProductId): string | undefined {
  const p = ONE_TIME[product];
  for (const v of [p.envVar, ...p.legacyEnvVars]) if (process.env[v]) return process.env[v];
  return undefined;
}

/** LIFETIME_OPEN=false ends the Founder deal (at the App Store launch). Unset means open. */
export const lifetimeOpen = () => process.env.LIFETIME_OPEN?.trim().toLowerCase() !== "false";

async function ownedProducts(userId: number): Promise<ProductId[]> {
  const rows = await purchaseStore.forUser(userId);
  return [...new Set(rows.map(r => r.product).filter(isProductId))];
}

const downloadLimiter = rateLimit({
  windowMs: 15 * 60 * 1000, limit: 60, standardHeaders: true, legacyHeaders: false,
  message: { error: "Too many downloads at once. Wait a few minutes and try again." },
});

/** Return links go to PUBLIC_URL when set; a caller-supplied Origin header is only used in development. */
function origin(req: Request) {
  if (process.env.PUBLIC_URL || process.env.NODE_ENV === "production") return publicUrl();
  return req.headers.origin || publicUrl();
}

export function registerCommerceRoutes(app: Express, stripe: Stripe | null) {
  app.get("/api/shop", async (req, res) => {
    try {
      const sold = await purchaseStore.countLifetime();
      const life = lifetimeStatus(sold, lifetimeOpen());
      const owned = req.isAuthenticated?.() && req.user ? await ownedProducts(req.user.id) : [];
      res.set("Cache-Control", "no-store").json({
        checkoutEnabled: !!stripe,
        products: PRODUCT_IDS.map(id => ({ id, price: ONE_TIME[id].price, available: !!stripe && !!priceIdFor(id), owned: owned.includes(id) })),
        lifetime: { ...life, ends: "App Store launch" },
        owned,
        lifetimePro: !!req.user?.lifetimePro,
      });
    } catch (e) {
      logger.error("[commerce] shop failed", e);
      res.status(500).json({ error: "We couldn't load the shop just now. Try again in a minute." });
    }
  });

  app.post("/api/checkout/one-time", async (req, res) => {
    if (!req.isAuthenticated?.() || !req.user) return res.status(401).json({ error: "Log in to buy, so your purchase is saved to your account.", code: "login_required" });
    const product = req.body?.product;
    if (!isProductId(product)) return res.status(400).json({ error: "Choose a pack or the Founder lifetime deal.", code: "unknown_product" });
    const user = req.user;
    const owned = await ownedProducts(user.id);

    if (product === "pro_lifetime") {
      if (user.lifetimePro || owned.includes("pro_lifetime")) return res.status(409).json({ error: "You already have Founder Pro lifetime. Nothing more to pay.", code: "already_owned" });
      const life = lifetimeStatus(await purchaseStore.countLifetime(), lifetimeOpen());
      if (life.state === "closed") return res.status(410).json({ error: "The Founder lifetime deal has ended. Pro is still available monthly or yearly. No payment was taken.", code: "lifetime_closed" });
      if (life.state === "sold_out") return res.status(409).json({ error: `All ${life.cap} Founder lifetime places have gone. Pro is still available monthly or yearly. No payment was taken.`, code: "sold_out" });
    } else if (owned.includes(product)) {
      return res.status(409).json({ error: "You already own this pack. It's in Your downloads.", code: "already_owned" });
    }

    const priceId = priceIdFor(product);
    if (!priceId) {
      console.warn(`Checkout refused: ${ONE_TIME[product].envVar} is not set`);
      return res.status(503).json({ error: "Checkout for this isn't set up yet. No payment was taken. Please try again later.", code: "price_not_configured", product });
    }
    if (!stripe) return res.status(503).json({ error: "Payments aren't available right now. No payment was taken.", code: "billing_not_configured" });

    try {
      const o = origin(req);
      const session = await stripe.checkout.sessions.create({
        mode: "payment",
        line_items: [{ price: priceId, quantity: 1 }],
        ...(user.stripeCustomerId ? { customer: user.stripeCustomerId } : { customer_email: user.email || undefined, customer_creation: "always" as const }),
        allow_promotion_codes: true,
        automatic_tax: { enabled: process.env.STRIPE_AUTOMATIC_TAX === "true" },
        ...(process.env.STRIPE_AUTOMATIC_TAX === "true" && user.stripeCustomerId ? { customer_update: { address: "auto" as const } } : {}),
        // Sessions stay open 30 minutes (Stripe's minimum), which keeps the lifetime cap tight.
        expires_at: Math.floor(Date.now() / 1000) + 30 * 60,
        custom_text: { submit: { message: ONE_TIME[product].kind === "pack"
          ? "Digital download. Your files are ready as soon as you pay; refunds within 14 days, see Kinora's refund policy."
          : "Pro for the life of Kinora, paid once. Refunds within 14 days, see Kinora's refund policy." } },
        payment_intent_data: { metadata: { userId: String(user.id), product } },
        metadata: { userId: String(user.id), product },
        success_url: `${o}/purchase/success?session_id={CHECKOUT_SESSION_ID}&product=${product}`,
        cancel_url: `${o}/upgrade?canceled=true`,
      });
      res.json({ sessionId: session.id, url: session.url });
    } catch (error) {
      logger.error("Stripe one-time checkout error", error);
      res.status(502).json({ error: "Stripe couldn't start checkout. No payment was taken. Please try again.", code: "stripe_error" });
    }
  });

  app.get("/api/purchases/session/:id", async (req, res) => {
    if (!req.isAuthenticated?.() || !req.user) return res.status(401).json({ error: "Log in to see your purchase." });
    const id = String(req.params.id);
    if (!/^cs_[A-Za-z0-9_]{6,200}$/.test(id) && !(process.env.NODE_ENV === "test" && id.startsWith("test_"))) return res.status(400).json({ error: "That isn't a checkout reference." });
    const mine = (await purchaseStore.forUser(req.user.id)).find(p => p.stripeSessionId === id);
    if (mine) return res.json({ recorded: true, product: mine.product });
    // The webhook may not have arrived yet: ask Stripe directly. Only this user's own paid session is recorded.
    if (stripe && id.startsWith("cs_")) {
      try {
        const s = await stripe.checkout.sessions.retrieve(id);
        if (s.metadata?.userId === String(req.user.id)) {
          const r = await fulfilCheckoutSession(s);
          if (r.status !== "ignored") return res.json({ recorded: true, product: r.product });
          return res.json({ recorded: false, pending: s.payment_status === "unpaid" && s.status === "complete" });
        }
      } catch (e) {
        logger.error("[commerce] session lookup failed", e);
      }
    }
    res.json({ recorded: false });
  });

  app.get("/api/downloads", async (req, res) => {
    if (!req.isAuthenticated?.() || !req.user) return res.status(401).json({ error: "Log in to see your downloads." });
    const rows = await purchaseStore.forUser(req.user.id);
    const owned = [...new Set(rows.map(r => r.product))];
    const tier = req.user.tier;
    const items = PRODUCT_IDS.filter(id => ONE_TIME[id].kind === "pack" && canDownloadPack(tier, owned, id)).map(id => {
      const p = ONE_TIME[id];
      const bought = rows.find(r => r.product === id);
      return {
        product: id, name: p.name,
        via: bought ? "purchase" : "pro",
        purchasedAt: bought?.createdAt ?? null,
        building: p.build ? isBuilding(p.build) : false,
        files: p.files.map(f => ({ id: f.id, label: f.label, hint: f.hint, sizeMb: f.sizeMb, ...fileStatus(f) })),
      };
    });
    res.set("Cache-Control", "no-store").json({
      items,
      purchases: rows.map(r => ({ product: r.product, name: ONE_TIME[r.product as ProductId]?.name ?? r.product, createdAt: r.createdAt, amountTotal: r.amountTotal, currency: r.currency })),
      lifetimePro: !!req.user.lifetimePro,
      canBuild: canBuild(),
    });
  });

  app.get("/api/downloads/:product/:file", downloadLimiter, async (req, res) => {
    if (!req.isAuthenticated?.() || !req.user) return res.status(401).json({ error: "Log in to download your packs." });
    const product = req.params.product;
    if (!isProductId(product) || ONE_TIME[product].kind !== "pack") return res.status(404).json({ error: "There's no pack with that name." });
    const f = packFile(product, req.params.file);
    if (!f) return res.status(404).json({ error: "There's no file with that name in this pack." });
    const owned = await ownedProducts(req.user.id);
    if (!canDownloadPack(req.user.tier, owned, product)) {
      return res.status(403).json({ error: "This pack isn't on your account. Buy it on the Plans page, or log in with the account you bought it with.", code: "not_owned" });
    }
    // Packs on Cloudflare R2: the ownership check above stays on this server; the bytes come from R2.
    if (r2Configured()) {
      const url = presignPackDownload(f.file);
      if (req.query.check) return res.set("Cache-Control", "no-store").json({ ready: true, bytes: fileStatus(f).bytes, via: "r2" });
      res.setHeader("Cache-Control", "private, no-store");
      res.setHeader("Referrer-Policy", "no-referrer");
      return res.redirect(302, url!);
    }
    const st = fileStatus(f);
    if (!st.ready) {
      const build = ONE_TIME[product].build!;
      if (canBuild()) {
        void buildPacks(build);
        return res.status(202).json({ status: "preparing", error: "We're preparing this pack on the server. It takes a few minutes the first time. Try again shortly; you can leave this page.", code: "preparing" });
      }
      return res.status(503).json({ error: "This file isn't ready on the server yet. We've been told; please try again later, or email support.", code: "not_ready" });
    }
    // ?check=1: the page asks first (so it can show "preparing" or an error), then sends the browser to stream it.
    if (req.query.check) return res.set("Cache-Control", "no-store").json({ ready: true, bytes: st.bytes });
    res.setHeader("Content-Type", "application/zip");
    res.setHeader("Content-Disposition", `attachment; filename="${f.file}"`);
    res.setHeader("Content-Length", String(st.bytes));
    res.setHeader("Cache-Control", "private, no-store");
    const stream = fs.createReadStream(pathOf(f));
    stream.on("error", (e) => { logger.error("[commerce] download stream failed", e); if (!res.headersSent) res.status(500).end(); else res.destroy(); });
    stream.pipe(res);
  });

  if (process.env.NODE_ENV === "test") {
    // Test-only: simulate a completed purchase for the signed-in user. Never registered outside NODE_ENV=test.
    app.post("/api/test/purchase", async (req, res) => {
      if (!req.isAuthenticated?.() || !req.user) return res.status(401).json({ error: "Log in first." });
      const product = req.body?.product;
      if (!isProductId(product)) return res.status(400).json({ error: "unknown product" });
      const sessionId = `test_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
      const status = await purchaseStore.record({ userId: req.user.id, product, stripeSessionId: sessionId, amountTotal: ONE_TIME[product].price * 100, currency: "usd", email: req.user.email });
      await paymentHappened({ userId: req.user.id, kind: "one_time", sourceId: sessionId, amountCents: ONE_TIME[product].price * 100, currency: "usd", product });
      const { forgetLifetime } = await import("./store");
      forgetLifetime(req.user.id);
      res.json({ status, sessionId });
    });
  }
}

/** The subscription an invoice bills (newer API versions nest it under parent.subscription_details). */
export function subscriptionOfInvoice(invoice: Stripe.Invoice): string | null {
  const i = invoice as unknown as { parent?: { subscription_details?: { subscription?: string | { id: string } | null } | null } | null; subscription?: string | { id: string } | null };
  const s = i.parent?.subscription_details?.subscription ?? i.subscription ?? null;
  return typeof s === "string" ? s : s?.id ?? null;
}

/** Map a Stripe subscription's price back to a plan tier; falls back to its metadata, then Pro. */
export function tierForSubscription(subscription: Stripe.Subscription): TierType {
  const priceIds = subscription.items?.data?.map((i) => i.price?.id) ?? [];
  for (const plan of Object.values(BILLING_PLANS)) {
    const id = process.env[plan.envVar];
    if (id && priceIds.includes(id)) return plan.tier;
  }
  const fromMeta = subscription.metadata?.tier;
  // Subscriptions from the old $12/month "Kinora Pro" checkout carry no metadata: they are Pro.
  return fromMeta ? normalizeTier(fromMeta) : "pro";
}

/**
 * Stripe webhook: keeps each account's plan in step with its subscription and
 * records one-time purchases. Signatures are checked against the raw request
 * body (captured in server/index.ts).
 */
export function registerStripeWebhook(app: Express, stripe: Stripe | null) {
  app.post("/api/stripe-webhook", async (req: Request, res: Response) => {
    if (!stripe) {
      return res.status(503).json({ error: "Payment processing not configured" });
    }

    const sig = req.headers["stripe-signature"];
    const secret = process.env.STRIPE_WEBHOOK_SECRET;
    let event: Stripe.Event;

    try {
      if (secret) {
        if (!sig) return res.status(400).json({ error: "No signature" });
        const rawBody: Buffer | string = (req as unknown as { rawBody?: Buffer }).rawBody ?? JSON.stringify(req.body);
        event = stripe.webhooks.constructEvent(rawBody, sig, secret);
      } else if (process.env.NODE_ENV === "production") {
        logger.error("STRIPE_WEBHOOK_SECRET is not set: refusing unsigned webhook in production");
        return res.status(400).json({ error: "Webhook signing secret not configured" });
      } else {
        console.warn("STRIPE_WEBHOOK_SECRET not set: accepting an unverified webhook (development only)");
        event = req.body as Stripe.Event;
      }
    } catch (err: any) {
      logger.error("Webhook signature verification failed", err);
      return res.status(400).send(`Webhook Error: ${err.message}`);
    }

    const { storage } = await import("../../core/storage");

    try {
      switch (event.type) {
        case "checkout.session.completed":
        case "checkout.session.async_payment_succeeded": {
          const session = event.data.object as Stripe.Checkout.Session;
          if (session.mode === "payment") {
            const r = await fulfilCheckoutSession(session);
            if (r.status === "ignored") console.log(`[commerce] checkout ${session.id} not recorded: ${r.reason}`);
            break;
          }
          const userId = session.metadata?.userId;
          if (event.type === "checkout.session.completed" && userId && session.subscription) {
            const subscriptionId = typeof session.subscription === "string" ? session.subscription : session.subscription.id;
            const tier = normalizeTier(session.metadata?.tier || "pro");
            await storage.updateUserTier(parseInt(userId), tier === "free" ? "pro" : tier, null);
            await storage.updateUserStripeInfo(parseInt(userId), session.customer as string, subscriptionId);
          }
          break;
        }

        case "customer.subscription.updated":
        case "customer.subscription.deleted": {
          const subscription = event.data.object as Stripe.Subscription;
          const customerId = typeof subscription.customer === "string" ? subscription.customer : subscription.customer.id;
          const user = await storage.getUserByStripeCustomerId(customerId);
          if (!user) break;
          const live = event.type !== "customer.subscription.deleted" && (subscription.status === "active" || subscription.status === "trialing");
          // A plan switch in the portal (Plus <-> Pro) changes the tier; anything else not live drops to Free.
          // A Founder lifetime holder still reads as Pro: entitlements come from the purchase, not this column.
          await storage.updateUserTier(user.id, live ? tierForSubscription(subscription) : "free", null);
          break;
        }

        case "customer.subscription.trial_will_end": {
          // Stripe sends this 3 days before a trial ends: remind, with the date and amount, so no one is charged by surprise
          const subscription = event.data.object as Stripe.Subscription;
          const customerId = typeof subscription.customer === "string" ? subscription.customer : subscription.customer.id;
          const user = await storage.getUserByStripeCustomerId(customerId);
          if (!user?.email || !subscription.trial_end) break;
          const price = subscription.items?.data?.[0]?.price;
          const cents = price?.unit_amount ?? 0, cur = (price?.currency ?? "usd").toUpperCase();
          const per = price?.recurring?.interval === "month" ? "a month" : "a year";
          const amount = `${new Intl.NumberFormat("en-US", { style: "currency", currency: cur }).format(cents / 100)} ${per}`;
          const plan = tierForSubscription(subscription) === "pro" ? "Kinora Pro" : "Kinora Plus";
          const r = await sendTrialEnding(user.email, { plan, endsAt: new Date(subscription.trial_end * 1000), amount, manageUrl: `${publicUrl()}/upgrade` });
          if (!r.sent) console.warn(`[commerce] trial reminder for user ${user.id} not sent: ${r.reason}`);
          break;
        }

        case "invoice.paid": {
          // Money received for a plan: the /admin Channels ledger, and "give a month, get a month" rewards
          // (a referred friend's first paid invoice). Free (zero) invoices, e.g. trials, are ignored.
          const invoice = event.data.object as Stripe.Invoice;
          if (!invoice.amount_paid || invoice.amount_paid <= 0) break;
          const customerId = typeof invoice.customer === "string" ? invoice.customer : invoice.customer?.id;
          if (!customerId) break;
          const user = await storage.getUserByStripeCustomerId(customerId);
          if (!user) { console.warn(`[commerce] invoice ${invoice.id} paid by an unknown customer ${customerId}`); break; }
          await paymentHappened({
            userId: user.id, kind: "invoice", sourceId: invoice.id ?? `inv_${event.id}`, amountCents: invoice.amount_paid, currency: invoice.currency ?? null,
            firstInvoice: invoice.billing_reason === "subscription_create", customerId,
            subscriptionId: subscriptionOfInvoice(invoice),
          });
          break;
        }

        case "invoice.payment_failed": {
          const invoice = event.data.object as Stripe.Invoice;
          // Stripe retries and then cancels; the subscription.updated event moves the plan.
          console.warn(`Payment failed for customer ${String(invoice.customer)}`);
          break;
        }
      }

      res.json({ received: true });
    } catch (error) {
      logger.error("Webhook handler error", error);
      res.status(500).json({ error: "Webhook handler failed" });
    }
  });
}
