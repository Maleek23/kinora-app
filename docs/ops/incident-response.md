# Incident response

Four steps for any incident (operating plan, section 14):

1. **Contain**: roll back, turn off a feature, rotate a key.
2. **Assess**: what broke, since when, who and what data were affected.
3. **Notify**: affected users without undue delay; the regulator within 72 hours if EU personal data is at risk (ask a lawyer).
4. **Write it up**: a one-page post-mortem within 5 days (template at the end).

Keep a log while it happens: time, what you saw, what you did. Times in UTC.

**Who:** the founder decides on rollbacks, user notices and anything legal. An agent can investigate, draft notices and prepare fixes on a branch.

---

## A. The site is down or very slow

**Signs:** `/api/health` doesn't answer or isn't `ok`, Render shows the service as failed, users report errors.

1. Check `https://kinorafilm.com/api/health` and the `onrender.com` URL. If only the custom domain fails, it's DNS or the certificate: Render → Settings → Custom Domains.
2. Render → `kinora` → **Events**: did a deploy just happen? If yes, **Rollback** to the previous deploy now; investigate after.
3. Render → **Logs**: look for the crash. Common causes:
   - `SESSION_SECRET environment variable is required`: the variable was removed. Restore it (changing it signs everyone out).
   - Database connection errors: see C.
   - Out of memory (`JavaScript heap out of memory`, restarts in Events): move to a bigger plan (Settings → Instance type) and investigate the request that caused it.
4. Render → **Metrics**: CPU, memory, response times. A traffic spike? Add an instance or a bigger plan.
5. Render status page for a platform outage. If it's Render, post a short notice and wait.
6. Once back: smoke test (`docs/DEPLOY.md` section 5).

Users' photos never leave their devices, so an outage loses no photos. Saved looks live in the browser and are safe too.

## B. Payments failing

**Signs:** checkout errors on `/upgrade`, Stripe shows failed webhooks, paying users stuck on Free.

1. Stripe → **Developers → Webhooks** → the Kinora endpoint: recent deliveries failing?
   - `400` / signature errors: `STRIPE_WEBHOOK_SECRET` doesn't match the endpoint's signing secret (e.g. after recreating the endpoint, or test vs live mixed up). Copy the secret again into Render and redeploy, then **Resend** the failed events from Stripe.
   - `5xx` / timeouts: the site is down (A) or the database is (C). Fix that, then resend.
2. Checkout says "isn't set up yet": a `STRIPE_PRICE_*` variable is missing or points at a test price in live mode. Fix it in Render.
3. Checkout opens but cards fail: Stripe → Payments for the decline reason. Stripe-side problems: check Stripe's status page.
4. **Paid but still on Free:** find the customer in Stripe, confirm the subscription is active, resend the `checkout.session.completed` event. If that isn't possible, set the user's tier by hand in the database (see C, with a backup first) and note it.
5. Tell affected users (macro "Payment problem resolved"). Refund anyone double-charged.
6. If a key may have leaked: Stripe → Developers → API keys → **Roll** the key, update `STRIPE_SECRET_KEY` in Render, redeploy.

To stop all new checkouts quickly, remove the four `STRIPE_PRICE_*` values in Render: checkout then refuses safely and nothing is charged.

## C. Data problem (wrong, missing or exposed data)

**Signs:** users missing accounts or plans, errors mentioning the database, or data seen by the wrong person.

1. **Stop the damage:** roll back the deploy that caused it, or put the service in maintenance (Render → Settings → Maintenance mode, paid plans).
2. **Take a backup now**, before touching anything (`backup-restore.md`, "Export now").
3. Work out the scope with read-only queries (Render → `kinora-db` → **Connect** → `psql`, or the Shell tab of the web service). Write down the queries.
4. Fix forward with a script reviewed by the founder, or restore (`backup-restore.md`). Point-in-time recovery to a new database is the safest restore: check it, then switch `DATABASE_URL`.
5. **Exposed personal data** (emails, account details): this is a security incident. Rotate `SESSION_SECRET` (signs everyone out), rotate any keys involved, preserve logs, and ask a lawyer about notification duties (72 hours for the EU regulator).
6. Notify affected users in plain words: what happened, what data, what we did, what they should do.

## D. A key or password leaked

Rotate first, then investigate: `SESSION_SECRET` (Render → Environment; everyone is signed out), `STRIPE_SECRET_KEY` and `STRIPE_WEBHOOK_SECRET` (Stripe → roll), `RESEND_API_KEY` (Resend → revoke and create), the database password (Render → `kinora-db` → rotate credentials; `DATABASE_URL` updates through the Blueprint link). Check GitHub, Render and Stripe audit logs for use you don't recognise.

---

## Post-mortem template (one page, within 5 days)

**Incident:** ____ · **Date:** ____ · **Duration:** ____ · **Severity:** low / medium / high
**Author:** ____ · **Reviewed by:** founder

1. **Summary**: two sentences a user would understand.
2. **Impact**: who was affected, for how long, money involved, data involved.
3. **Timeline (UTC)**: detected, contained, fixed, users told.
4. **Cause**: what went wrong, and why our checks didn't catch it.
5. **What went well / what didn't.**
6. **Actions**: each with an owner and a date (e.g. a new CI check, an alert, a runbook change).
