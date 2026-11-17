# Stripe setup for Kinora plans

The app never hardcodes an amount. Checkout charges whatever the Stripe Price IDs in the environment point to, and the Plans page shows the display prices in `shared/tiers.ts`. Keep the two in step.

If a Price ID is missing, checkout refuses with HTTP 503 and `code: "price_not_configured"` (`POST /api/create-checkout-session` for plans, `POST /api/checkout/one-time` for packs and the Founder deal), and the Plans page shows "Checkout for this … isn't set up yet. No payment was taken." Nothing is charged.

Do everything in **test mode** first, then repeat in live mode.

## 1. Products and prices

| Product | Price | Type | Env var for the Price ID |
|---|---|---|---|
| Kinora Plus | $4.99 / month | Recurring, monthly | `STRIPE_PRICE_PLUS_MONTHLY` |
| Kinora Plus | $39.99 / year | Recurring, yearly | `STRIPE_PRICE_PLUS_YEARLY` |
| Kinora Pro | $9.99 / month | Recurring, monthly | `STRIPE_PRICE_PRO_MONTHLY` |
| Kinora Pro | $79.00 / year | Recurring, yearly | `STRIPE_PRICE_PRO_YEARLY` |
| Resolve & DJI Starter pack | $24.00 | One-time | `STRIPE_PRICE_PACK_STARTER` |
| Cine Print pack (240 cubes) | $49.00 | One-time | `STRIPE_PRICE_PACK_CINEPRINT` (the older `STRIPE_PRICE_PACK_CINE` is still read) |
| Kinora Pro, Founder lifetime | $149.00 | One-time, first 250, web only | `STRIPE_PRICE_LIFETIME` (the older `STRIPE_PRICE_PRO_LIFETIME` is still read) |

Steps in the dashboard:

1. **Product catalogue → Add product** → name "Kinora Plus". Add a recurring price of $4.99 monthly, then **Add another price** for $39.99 yearly.
2. On each price, open **More pricing options → Currency options** and add EUR and GBP:
   - Plus: €4.99 / €39.99 · £4.49 / £35.99
   - Pro: €9.99 / €79.00 · £8.99 / £69.00
3. Set **Tax behaviour**: *Exclusive* for USD, *Inclusive* for EUR and GBP.
4. Repeat for "Kinora Pro" ($9.99 monthly, $79 yearly) and the one-time products.
5. Copy each Price ID (`price_…`) into the host's environment variables (Render → Environment). Never commit them with real values.

## 2. Webhook

1. **Developers → Webhooks → Add endpoint**: `https://<your-domain>/api/stripe-webhook`.
2. Events: `checkout.session.completed`, `checkout.session.async_payment_succeeded`, `customer.subscription.updated`, `customer.subscription.deleted`, `customer.subscription.trial_will_end`, `invoice.paid`, `invoice.payment_failed`. (`invoice.paid` records plan revenue for /admin Channels and triggers referral rewards; `trial_will_end` sends the trial reminder email. An endpoint created earlier needs both added.)
3. Copy the signing secret into `STRIPE_WEBHOOK_SECRET`. In production the server rejects webhook calls when this is unset.

## 3. Tax, portal and trials

- **Settings → Tax**: turn on Stripe Tax and set the origin address. Add registrations only where your accountant says to. Then set `STRIPE_AUTOMATIC_TAX=true`.
- **Settings → Billing → Customer portal**: allow cancelling, switching between Plus and Pro, and switching between monthly and yearly.
- **Trials**: yearly plans get a 7-day trial by default (`STRIPE_ANNUAL_TRIAL_DAYS`; `0` turns it off, at most 30). One trial per person: an account that has subscribed before gets none. Kinora emails a reminder 3 days before the trial ends (needs the `customer.subscription.trial_will_end` event below and Resend). Monthly plans never get a trial.

## 4. Test

1. Set `STRIPE_SECRET_KEY` (test key, `sk_test_…`) and the seven `STRIPE_PRICE_*` IDs. Restart the server.
2. On /upgrade, choose a plan and pay with card `4242 4242 4242 4242`, any future date and any CVC.
3. Check that the account's plan changes to Plus or Pro (Settings shows it), and that cancelling in the portal moves it back to Free at the end of the period.
4. Buy the Starter pack: you land on /purchase/success, then **Your downloads** lists it and the zip downloads. Buy the Founder lifetime with another test account: Settings shows Pro, and the Plans card's count drops by one.
5. Repeat with live keys and live Price IDs.

## One-time purchases: packs and the Founder lifetime deal

**How a purchase works.** The Plans page (and Looks) call `POST /api/checkout/one-time` with `pack_starter`, `pack_cineprint` or `pro_lifetime`. The server opens Stripe Checkout in `mode: payment` with the product's Price ID and puts `userId` and `product` in the session metadata. When Stripe sends `checkout.session.completed` (or `checkout.session.async_payment_succeeded` for slower payment methods), the webhook records a row in `purchases`: user, product, Checkout session id, PaymentIntent id, amount, currency and time. The session id is unique, so a retried webhook is recorded once. If the buyer reaches the success page before the webhook, the page asks the server, which reads that session from Stripe and records it the same way.

**Founder lifetime.** A completed `pro_lifetime` purchase makes the account read as Pro on every request, with no expiry, whatever the stored plan says, so a cancelled subscription can't remove it (`shared/tiers.ts` `effectiveTier`, `server/core/entitlements.ts`). The server counts completed lifetime purchases and refuses new checkouts at 250 (HTTP 409 `sold_out`); the Plans page shows "X of 250 left" from the same count. Checkout sessions expire after 30 minutes, so at most a handful of sessions opened just before the 250th sale can still complete; they are honoured and logged. **End the deal at the App Store launch** by setting `LIFETIME_OPEN=false` (HTTP 410 `lifetime_closed`, and the card says it has ended).

**Refunds.** Refund in the Stripe dashboard. The purchase row stays, so a refunded pack still downloads and a refunded lifetime still reads as Pro until you remove the row (`DELETE FROM purchases WHERE stripe_session_id = 'cs_…'`, or the entry in `data/commerce.json`). Handling `charge.refunded` automatically is a later step.

**Receipts.** With `RESEND_API_KEY` set, the buyer gets a receipt with a link to /downloads. Without it the email is skipped (logged), and the success page and /downloads carry everything.

### Pack files

Downloads are checked on the server (`GET /api/downloads/:product/:file`): the account must own the pack, or be Pro (Pro includes both packs). Then the server streams a zip from `PACKS_DIR` (default `<DATA_DIR>/packs`). Zips are never committed to git.

| Product | Files | Size (zipped) |
|---|---|---|
| Starter | `Kinora-Resolve-Pack.zip`, `Kinora-DJI-Action5-Pack.zip` | ~116 MB + ~91 MB |
| Cine Print | one zip per input: Rec.709, Apple Log, DJI D-Log M, DaVinci Intermediate, DWG Color Managed (48–80 MB each), plus `Kinora-Cine-Print-Pack.zip` with everything (~326 MB) | ~660 MB in all |

The Cine Print pack is split by input so people download only what they shoot; each part has the READ ME and contact sheet, and "Everything" is there for those who want it all.

Fill the cache one of two ways:

- **Ahead of time (recommended):** `npm run packs -- all --split --clean --out $PACKS_DIR`. It takes about 15 minutes of one CPU core (Cine Print alone ~12 minutes) and needs ~2.5 GB free while it runs, ~1 GB after.
- **On demand:** the first download of a missing file starts a build on the server (the same builder through `tsx`, so it needs the dev dependencies, which Render's `npm ci` installs). A lock file stops two builds of the same pack; the buyer sees "We're preparing this pack" and tries again a few minutes later. `PACKS_BUILD_ON_START=true` builds at start instead; `PACKS_AUTO_BUILD=false` turns building off (the Docker image has no dev dependencies, so pre-build there).

On Render, attach a persistent disk (1–3 GB) and set `PACKS_DIR` to a folder on it; without one the zips are rebuilt after every deploy.

### Packs on Cloudflare R2 (recommended: no bandwidth bill, no disk)

Pack zips are the big bandwidth cost (one Cine Print download is 326 MB; Render includes 5–25 GB a month and charges $0.15/GB after). R2 charges nothing for downloads and its free tier holds all ~1 GB of zips.

1. Cloudflare dashboard → **R2** → **Create bucket** `kinora-packs` (private; don't connect a public domain).
2. **R2 → Manage API tokens → Create API token**: permission **Object Read & Write**, limited to that bucket. Copy the Access Key ID and Secret Access Key (shown once) and your Account ID.
3. On your laptop, with those four values in the environment: `npm run packs:upload`. It builds the split packs (~15 minutes) and uploads the eight zips (`--skip-build --dir <folder>` re-uses zips you already built; files already in R2 at the same size are skipped).
4. On the host set `R2_ACCOUNT_ID`, `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY`, `R2_BUCKET` (and leave `R2_PUBLIC=false`). Remove the persistent disk and `PACKS_DIR`.

Downloads then work like this: `GET /api/downloads/:product/:file` checks the account owns the pack (or is Pro) on Kinora's server, exactly as before, then answers with a redirect to a signed R2 link that works for 10 minutes (`R2_URL_TTL`, 300–900 seconds). The link names one file, can't list the bucket, and is never shown to anyone who doesn't own the pack. The server no longer builds packs while R2 is configured. Re-run `npm run packs:upload` whenever the looks change.

## Referral rewards ("give a month, get a month")

With `REFERRALS_ON=true`, when a friend who signed up with a member's link pays their first plan invoice, the webhook (`invoice.paid`) credits both accounts one month: a **customer balance credit** (Customers → the customer → Balance) equal to one month of that customer's own plan (a twelfth of a yearly price), which Stripe applies to their next invoice. A member with no paid plan gets 30 days of Plus on their account instead. Each credit is created with an idempotency key (`kinora-referral-<id>-friend` / `-referrer`), so a retried webhook can't credit twice. Rewards stop at 12 months a year per member. A failed credit (for example a Stripe outage) shows as `reward_failed` in /admin with a **retry** link. If you refund the friend's first payment, remove the credits by hand in the dashboard (Balance → adjust).

## Existing subscribers

Accounts stored with the old tier names keep working. `creator` reads as **Plus**, `pro` stays **Pro**, and `studio` reads as **Pro**. Subscriptions created at the old $12/month inline price keep billing at that price in Stripe until you migrate them; their entitlements are Pro.
