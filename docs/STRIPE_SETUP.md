# Stripe setup for Kinora plans

The app never hardcodes an amount. Checkout charges whatever the Stripe Price IDs in the environment point to, and the Plans page shows the display prices in `shared/tiers.ts`. Keep the two in step.

If a Price ID is missing, `POST /api/create-checkout-session` refuses with HTTP 503 and `code: "price_not_configured"`, and the Plans page shows "Checkout for this plan isn't set up yet". Nothing is charged.

Do everything in **test mode** first, then repeat in live mode.

## 1. Products and prices

| Product | Price | Type | Env var for the Price ID |
|---|---|---|---|
| Kinora Plus | $4.99 / month | Recurring, monthly | `STRIPE_PRICE_PLUS_MONTHLY` |
| Kinora Plus | $39.99 / year | Recurring, yearly | `STRIPE_PRICE_PLUS_YEARLY` |
| Kinora Pro | $9.99 / month | Recurring, monthly | `STRIPE_PRICE_PRO_MONTHLY` |
| Kinora Pro | $79.00 / year | Recurring, yearly | `STRIPE_PRICE_PRO_YEARLY` |
| Resolve & DJI Starter pack | $24.00 | One-time | `STRIPE_PRICE_PACK_STARTER` (not wired yet) |
| Cine Print 240-cube pack | $49.00 | One-time | `STRIPE_PRICE_PACK_CINE` (not wired yet) |
| Kinora Pro, Founder lifetime | $149.00 | One-time, first 250, web only | `STRIPE_PRICE_PRO_LIFETIME` (not wired yet) |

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
2. Events: `checkout.session.completed`, `customer.subscription.updated`, `customer.subscription.deleted`, `invoice.payment_failed`.
3. Copy the signing secret into `STRIPE_WEBHOOK_SECRET`. In production the server rejects webhook calls when this is unset.

## 3. Tax, portal and trials

- **Settings → Tax**: turn on Stripe Tax and set the origin address. Add registrations only where your accountant says to. Then set `STRIPE_AUTOMATIC_TAX=true`.
- **Settings → Billing → Customer portal**: allow cancelling, switching between Plus and Pro, and switching between monthly and yearly.
- **Trials (optional)**: set `STRIPE_ANNUAL_TRIAL_DAYS=7` to give yearly plans a 7-day trial. Monthly plans never get a trial.

## 4. Test

1. Set `STRIPE_SECRET_KEY` (test key, `sk_test_…`) and the four `STRIPE_PRICE_*` IDs. Restart the server.
2. On /upgrade, choose a plan and pay with card `4242 4242 4242 4242`, any future date and any CVC.
3. Check that the account's plan changes to Plus or Pro (Settings shows it), and that cancelling in the portal moves it back to Free at the end of the period.
4. Repeat with live keys and live Price IDs.

## Existing subscribers

Accounts stored with the old tier names keep working. `creator` reads as **Plus**, `pro` stays **Pro**, and `studio` reads as **Pro**. Subscriptions created at the old $12/month inline price keep billing at that price in Stripe until you migrate them; their entitlements are Pro.
