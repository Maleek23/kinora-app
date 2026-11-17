# Deploying Kinora

Kinora is one Node server (Express) that serves the built web app and its API, plus an optional Postgres database. Two ways to host it:

- **The $7/month setup, from `render.free.yaml`** (recommended while money is tight): a Render web service, with Neon's free Postgres, Cloudflare R2 for the packs and Resend's free email tier. Section 0.
- **Render, from `render.yaml`**: one click creates the web service and a paid Render database (about $13/month).
- **Docker**: the `Dockerfile` runs anywhere that runs containers (Fly.io, Railway, a VPS).

Nothing here assumes a particular GitHub account or stored secrets. Every secret is entered in the host's dashboard, never committed.

---

## 0. The $7/month setup (Neon + R2 + Resend + Render)

Everything except the web service runs on a free tier, and nothing here needs a paid disk.

| Piece | Service | Cost per month | Free-tier limits that matter (check the pricing pages; they change) |
| --- | --- | --- | --- |
| Web app and API | Render web service, **Starter** | **$7** | Always on. `plan: free` costs $0 but sleeps after ~15 idle minutes and takes about a minute to wake. |
| Database | **Neon** free Postgres | $0 | About 0.5 GB of storage, and the database pauses when idle (first query after a pause is slower). Kinora's tables are small. |
| Pack downloads | **Cloudflare R2** | $0 | 10 GB stored, no download (egress) fees. The packs are about 1 GB. |
| Email | **Resend** free | $0 | About 3,000 emails a month and 100 a day, one sending domain. |
| Sequence-email timer | **cron-job.org** (or Render cron) | $0 (Render cron: about $1 minimum) | One call every 15 minutes. |
| Domain | any registrar | about $1 (≈ $10–15 a year) | |

Total: **about $7 a month plus the domain** (or about $1 on Render's free plan, if you accept the sleep). The bandwidth that would cost money on Render, the pack zips (326 MB for one Cine Print download), goes through R2 instead, for free.

### 0.1 Neon (database), 10 minutes

1. Sign up at neon.tech → **Create project** `kinora`, Postgres 16, region close to your Render region (e.g. AWS us-west-2 for Render's Oregon).
2. **Dashboard → Connect** → choose the **pooled** connection string. It looks like `postgresql://kinora_owner:…@ep-…-pooler.us-west-2.aws.neon.tech/neondb?sslmode=require`. Keep `?sslmode=require`; if the string also has `&channel_binding=require`, remove that part.
3. That whole string is `DATABASE_URL`. The server uses Neon's HTTP driver for queries and TLS for sessions; tables are created by `npx drizzle-kit push` (the pre-deploy step) and by the app itself on first use.

### 0.2 Cloudflare R2 (packs), 15 minutes plus the upload

1. Cloudflare dashboard → **R2** (it asks for a card to turn R2 on; the free tier isn't charged) → **Create bucket** `kinora-packs`. Leave public access **off**.
2. **R2 → Manage R2 API tokens → Create API token**: *Object Read & Write*, only this bucket. Copy the **Access Key ID**, **Secret Access Key** and your **Account ID**.
3. On your laptop, in the repo: `R2_ACCOUNT_ID=… R2_ACCESS_KEY_ID=… R2_SECRET_ACCESS_KEY=… R2_BUCKET=kinora-packs npm run packs:upload`. It builds the eight split zips (about 15 minutes) and uploads them.
4. The same four values go into Render (below). Buyers then download through a 10-minute signed link, after the server checks they own the pack. Details: [STRIPE_SETUP.md](STRIPE_SETUP.md#packs-on-cloudflare-r2-recommended-no-bandwidth-bill-no-disk).

### 0.3 Resend (email), 15 minutes plus DNS time

1. Sign up at resend.com → **Domains → Add domain** `kinorafilm.com` → add the DNS records it shows at your registrar → wait for **Verified**.
2. **API Keys → Create** (sending access) → that's `RESEND_API_KEY`. Set `EMAIL_FROM` to e.g. `Kinora <hello@kinorafilm.com>`.
3. Set `POSTAL_ADDRESS` (a PO box or a virtual mailbox is fine). Marketing emails must show one (CAN-SPAM); without it the sequence emails wait instead of sending.

### 0.4 Render (the web service)

1. Render → **New → Blueprint** → your repository → **Blueprint file path: `render.free.yaml`**.
2. Fill in the values it asks for: `DATABASE_URL` (Neon), the four `R2_*`, `RESEND_API_KEY`, `EMAIL_FROM`, `POSTAL_ADDRESS`, `ADMIN_EMAILS`, `PUBLIC_URL`, and the Stripe values when you're ready (they can stay empty at first). `SESSION_SECRET` and `CRON_SECRET` are generated for you.
3. Apply. Render builds, runs `npx drizzle-kit push` against Neon, starts the app and checks `/api/health` (it should say `"storage":"postgres"`).
4. Register your `ADMIN_EMAILS` address on the site straight away, then do the smoke test (section 5).

### 0.5 The free cron for sequence emails

The server sends due sequence emails every 5 minutes while it's awake (`EMAIL_WORKER_MINUTES`; `EMAIL_WORKER=off` turns that off). A free external cron makes sure they go out even if the process restarts or sleeps, and wakes a sleeping free instance:

- **cron-job.org** (free): create a job for `https://kinorafilm.com/api/cron/email`, every 15 minutes, method GET, and under **Advanced → Headers** add `Authorization: Bearer <CRON_SECRET>` (copy the value from Render → Environment). Using the header avoids URL-encoding the secret; `?key=<url-encoded secret>` also works.
- **Render cron job** (paid per run, about $1 a month minimum): New → Cron Job, schedule `*/15 * * * *`, command `curl -fsS -H "Authorization: Bearer $CRON_SECRET" https://kinorafilm.com/api/cron/email`, with `CRON_SECRET` set on the cron job too.

Both are safe to run together: a lease in the database lets only one run send at a time, and each email has a unique key, so nothing is sent twice. The response says how many were sent, skipped or postponed.

### 0.6 What to check in /admin after launch

- **Channels**: visits, sign-ups, activations, first exports, paid conversions and revenue per channel for the month. Type what you spent per channel into the Spend column; cost per sign-up turns red above $2.75 (change the limit there or with `SIGNUP_COST_LIMIT`). The link builder makes UTM links for each post.
- **Sequence emails**: whether email is really sending (Resend) or only logged, counts per email, and one person's send log.
- **Referrals** (after `REFERRALS_ON=true`): referrals, friends who paid, and the measured K. Keep the program if K stays at 0.04 or more after 8 weeks.

---

## 1. Render, step by step

**Cost:** about $7/month for the web service (Starter) plus about $6/month for the smallest paid Postgres (basic-256mb), at Render's prices on 8 November 2026. Check Render's pricing page before you start.

1. **Put the code in your own GitHub repository** with `chromatic-lut-tool` as the repository root (so `render.yaml`, `package.json` and `.github/` sit at the top level). For example `Maleek23/chromatic-lut-tool`.
2. **Turn on CI.** GitHub runs `.github/workflows/ci.yml` on every push and pull request without any setup. Push once and check the **Actions** tab shows a green run. Render waits for these checks before each deploy.
3. **Protect `main`** (optional, recommended): GitHub → Settings → Branches → add a rule for `main` with "Require status checks to pass" → pick `checks`.
4. **Create the Blueprint.** Render dashboard → **New → Blueprint** → connect GitHub and pick the repository → branch `main`. Render reads `render.yaml` and shows two resources: `kinora` (web service) and `kinora-db` (Postgres).
5. **Fill in the values it asks for** (every `sync: false` variable). See the table below. You can leave the Stripe and Resend ones empty for a first deploy: checkout and email then say they aren't set up, and nothing breaks.
6. **Apply.** Render creates the database, builds (`npm ci && npm run build`), creates the tables (`npx drizzle-kit push`, the pre-deploy step), starts `npm start` and waits for `/api/health`.
7. **Open the `onrender.com` URL** Render shows and run the smoke test (section 5).
8. **Set `PUBLIC_URL`** to that URL for now (Environment tab), and change it to `https://kinorafilm.com` once the domain works.

The region in `render.yaml` is `oregon`. Change it before step 4 if most users are elsewhere (`virginia`, `frankfurt`, `singapore`); it can't change later.

### Environment variables

| Name | Needed? | What to put |
| --- | --- | --- |
| `SESSION_SECRET` | Yes | Generated by Render. Don't change it unless you want everyone signed out. |
| `DATABASE_URL` | Yes (on Render) | Filled in from `kinora-db` automatically. |
| `ADMIN_EMAILS` | Recommended | Your email. That account runs as Pro and sees the Admin page. |
| `PUBLIC_URL` | Recommended | `https://kinorafilm.com` (no trailing slash). Used in emails, the sitemap and checkout return links. |
| `SUPPORT_EMAIL` | Recommended | The address shown in the app and emails. Default `support@kinorafilm.com` is a **placeholder** until that mailbox exists. |
| `EMAIL_FROM` | With Resend | e.g. `Kinora <noreply@kinorafilm.com>`. Verify the domain in Resend first. |
| `RESEND_API_KEY` | Optional | Password-reset and LUT emails. Unset: email is off and says so. |
| `STRIPE_SECRET_KEY` | For billing | `sk_live_…` (or `sk_test_…` while testing). |
| `STRIPE_WEBHOOK_SECRET` | For billing | `whsec_…` from the webhook (section 3). Required in production. |
| `STRIPE_PRICE_PLUS_MONTHLY`, `STRIPE_PRICE_PLUS_YEARLY`, `STRIPE_PRICE_PRO_MONTHLY`, `STRIPE_PRICE_PRO_YEARLY` | For billing | Price IDs (`price_…`). A missing one disables that plan's checkout safely. |
| `STRIPE_PRICE_PACK_STARTER`, `STRIPE_PRICE_PACK_CINEPRINT`, `STRIPE_PRICE_LIFETIME` | For packs | One-time products (Checkout in payment mode). See docs/STRIPE_SETUP.md. |
| `LIFETIME_OPEN` | Optional | `false` ends the Founder lifetime deal (set it at the App Store launch). |
| `PACKS_DIR` | For packs | Where built pack zips live. Needs a persistent disk (~1 GB; ~2.5 GB free while building). See docs/STRIPE_SETUP.md, "Pack files". |
| `STRIPE_ANNUAL_TRIAL_DAYS` | Optional | Yearly-plan trial in days. Unset = 7; `0` = no trial. |
| `APPLE_IAP_KEY_ID` | For the iPhone app | In-App Purchase key ID (App Store Connect → Users and Access → Integrations → In-App Purchase). |
| `APPLE_IAP_ISSUER_ID` | For the iPhone app | Issuer ID shown on that page. |
| `APPLE_IAP_KEY_P8` | For the iPhone app | The full text of the downloaded `.p8` key. |
| `APPLE_BUNDLE_ID` | Optional | Defaults to `app.kinora.camera`. |
| `STRIPE_AUTOMATIC_TAX` | Optional | `true` once Stripe Tax is set up. |
| `R2_ACCOUNT_ID`, `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY`, `R2_BUCKET` | Recommended | Pack zips on Cloudflare R2 (section 0.2). Set all four and the disk and `PACKS_DIR` aren't needed. `R2_URL_TTL` (seconds, 300–900, default 600) and `R2_PREFIX` (default `packs/`) are optional. |
| `POSTAL_ADDRESS` | With Resend | Shown in every sequence email footer. Real sends wait until it's set. |
| `CRON_SECRET` | Recommended | 16+ characters; the key for `/api/cron/email` (section 0.5). Unset: the route is off. |
| `EMAIL_WORKER`, `EMAIL_WORKER_MINUTES` | Optional | `off` stops the in-process email worker (use the cron only); minutes between runs, default 5. |
| `FOUNDER_NAME`, `TESTFLIGHT_LINK`, `DISCORD_LINK`, `FEEDBACK_FORM_LINK`, `SOCIAL_LINK`, `NODE_KIT_LINK` | Optional | Filled into the sequence emails. Missing links fall back to the site or a reply-by-email link. |
| `REFERRALS_ON` | Optional | `true` starts "give a month, get a month" (off by default). |
| `SIGNUP_COST_LIMIT` | Optional | Dollars per sign-up above which /admin Channels shows red. Default 2.75. |
| `NODE_VERSION` | Set | `22`, from `render.yaml`. |

Don't add `NODE_ENV` on Render: `npm ci` would skip the build tools. `npm start` sets production mode itself.

### Why sign-in works both on Render and on your laptop

The session cookie is marked `Secure` only when the request reached the app over HTTPS. Render ends HTTPS at its load balancer and passes the original protocol in the `X-Forwarded-Proto` header; the app trusts that one proxy hop (`trust proxy`), so on Render the cookie is `Secure`. On `http://localhost` there's no HTTPS, so the cookie is sent without `Secure` and the browser keeps it. Before this, a production build always set `Secure`, and over plain http the browser silently dropped the cookie: login returned 200 and every later request was 401. If you put a CDN such as Cloudflare in front of Render, set `TRUST_PROXY=2`.

---

## 2. Custom domain (kinorafilm.com)

1. Render → `kinora` → **Settings → Custom Domains → Add**: `kinorafilm.com`, then `www.kinorafilm.com`.
2. Render shows the DNS records to create. At your domain registrar:
   - `www`: a **CNAME** to the service's `onrender.com` host.
   - the bare domain (`@`): an **ALIAS/ANAME** to the same host if the registrar supports it, otherwise the **A record** Render shows.
   - Remove any other A/AAAA records for `@` and `www`.
3. Wait for Render to show **Verified** and **Certificate issued** (minutes to a few hours).
4. Set `PUBLIC_URL=https://kinorafilm.com` and redeploy.
5. Update the Stripe webhook URL and Resend sender to the new domain (sections 3 and 4).

You can also list the domains in `render.yaml` (the commented `domains:` block) so they're kept in code.

---

## 3. Stripe

Products, prices, currencies and tax: [STRIPE_SETUP.md](STRIPE_SETUP.md). For hosting:

- **Webhook URL:** `https://kinorafilm.com/api/stripe-webhook` (or the `onrender.com` URL until the domain works).
- **Events:** `checkout.session.completed`, `checkout.session.async_payment_succeeded`, `customer.subscription.updated`, `customer.subscription.deleted`, `customer.subscription.trial_will_end`, `invoice.paid`, `invoice.payment_failed`. (`invoice.paid` feeds revenue in /admin Channels and the referral rewards.)
- Copy the endpoint's signing secret into `STRIPE_WEBHOOK_SECRET`.
- Do it all in test mode first with test keys and test Price IDs, then repeat in live mode and swap the variables.

## 4. Email (Resend)

Add and verify `kinorafilm.com` in Resend (it gives you DNS records), create an API key, then set `RESEND_API_KEY` and `EMAIL_FROM`. Test with **Forgot password** on the live site.

### Email sequences

Sequence emails are scheduled automatically: the waitlist welcome (now, day 3, day 8), beta onboarding after someone redeems an invite (days 2, 6, 13; the invite itself is email 1), a pack buyer's follow-up (day 5; the receipt is email 1), and two nudges (signed up but no look after 2 days; applied a look but no export after 3 days). Each is checked again when due (for example the export nudge is skipped once they've exported), unsubscribed addresses are skipped, and one address gets at most one sequence email a day. Every email has a one-click unsubscribe link and `POSTAL_ADDRESS`. Without `RESEND_API_KEY` they're only written to the log. Copy lives in `server/features/email/sequenceTemplates.ts`. Sending runs inside the web process every few minutes and from the cron route (section 0.5).

---

## 5. Smoke test after every deploy (5 minutes)

1. `https://<site>/api/health` returns `{"ok":true,…,"storage":"postgres"}`.
2. The landing page loads and **Develop a photo, free** goes to Develop.
3. Develop → **Try the sample photo** → pick a look → **Export → Cube LUT (33)** downloads a `.cube`.
4. Sign up with a new email, reload the page: you're still signed in (cookie works over HTTPS).
5. `/help` loads; the contact address is the one you set.
6. Billing (when set up): `/upgrade` → choose Plus → Stripe checkout opens. In test mode pay with `4242 4242 4242 4242`; Settings then shows Plus.
7. Render → Logs shows no errors.

The automated version of steps 1–3 and 5 is `npm run ci:smoke` (it runs in CI on every push).

## 6. Rolling back

Render → `kinora` → **Events** → pick the last good deploy → **Rollback**. Then `git revert` the bad commit so `main` matches. Schema changes are additive only, so an older build works with a newer database. Full checklist: [ops/release-checklist.md](ops/release-checklist.md).

---

## 7. Docker instead of Render

```bash
docker build -t kinora .
# tables, first time and after schema changes (the build stage has the dev tools):
docker build --target build -t kinora-build .
docker run --rm -e DATABASE_URL=postgres://… kinora-build npx drizzle-kit push
# run
docker run -p 5000:5000 -e SESSION_SECRET=… -e DATABASE_URL=postgres://… -e PUBLIC_URL=https://… kinora
```

- Put an HTTPS proxy in front (Caddy, nginx, or the platform's). It must set `X-Forwarded-Proto`.
- Without `DATABASE_URL` the container keeps accounts in `/app/data`; mount a volume there or they vanish on restart.
- For an external Postgres with TLS, add `PGSSLMODE=require`.
- The image has a `HEALTHCHECK` on `/api/health`.

## 8. Local production check

```bash
npm ci && npm run build
SESSION_SECRET=local-test PORT=5000 npm start
# open http://localhost:5000, sign up, reload: still signed in
```
