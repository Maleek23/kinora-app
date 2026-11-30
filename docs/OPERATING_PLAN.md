# Kinora operating plan

Status: working plan
Last updated: 30 November 2026
Owner: founder
Execution: founder + coding agents

This is the plan behind `docs/ops/` and the roadmap. If a document and the code disagree, the code and `shared/tiers.ts` win. Fix the document in the same change that fixes the code.

## 1. Purpose

Kinora is a phone-first film and colour app. This plan keeps the product, the release process and the business aligned while the app is built in small, reversible changes.

It answers five questions:

1. What are we building, and what is true about it today?
2. How do we decide what ships next?
3. How does a change get from a branch to a user safely?
4. How do we support users and handle incidents?
5. How do we know whether the business is working?

## 2. Operating principles

- **Device first.** Photos and clips stay on the device. Looks and look preferences are the account-synced data. Do not add a server upload path for media without an explicit product decision, a privacy review and a migration plan.
- **Measured colour claims.** Every colour or performance claim must name its method and scope. Do not borrow a benchmark from another product or an old run. If a number is not measured for Kinora, say so.
- **Instrument, not toy.** The interface is paper, ink and a safelight accent, with hairlines and real renders. No gradients, card grids, glass panels or decorative particles. See `design_guidelines.md`.
- **One source of truth.** Plans and limits live in `shared/tiers.ts`. The `.kinora` schema lives in `shared/kinora.ts`. Prices charged come from Stripe Price IDs, not display copy. Tests and CI enforce the rest.
- **Small, reversible changes.** Work on a branch, open a PR, run the checks, and keep a rollback path. Never force-push `main` or commit secrets.
- **Truth in the UI.** A disabled feature is better than a fake one. Copy must describe what the current build does, including camera/log formats, export limits and what is still a preview.

## 3. Current release state

As of 30 November 2026, `main` includes:

- the shared `.kinora` look format and account look sync;
- an account-scoped Looks library with local-first storage, batching and last-writer-wins sync;
- per-account look preferences, import dedupe and tombstones;
- the existing Develop, Shoot, Look Lab, Looks, Compare, export and LUT-pack flows.

The next planned product work is portable Looks backup/restore, then offline/PWA caching. Known gaps are tracked in section 16; do not describe them as shipped.

## 4. Customers and jobs

Kinora is for photographers and filmmakers who want a film look without a desktop colour suite, and who may finish in Resolve, Premiere, Final Cut or CapCut.

The core jobs are:

- shoot or import a photo or clip on a phone;
- develop it through a look, grade and print;
- match a look from references or a before/after pair;
- keep the look across devices;
- export a finished image or video, or a LUT that carries the colour and tone into an editor;
- share one look, or keep a private backup of the whole shelf.

Do not invent market size, competitor revenue or user counts. Use measured product data when it exists.

## 5. Offer and pricing

The current plans are Free, Plus and Pro. Display names, limits and display prices live in `shared/tiers.ts`; the amounts actually charged come from the Stripe Price IDs described in `docs/STRIPE_SETUP.md`.

Rules:

- A price change is one coordinated change: `shared/tiers.ts`, Stripe, the App Store/RevenueCat products, tests and the relevant docs. Never hard-code a price in a page.
- The display price and the charged price must agree. If they cannot, checkout is disabled safely rather than charging the wrong amount.
- Legacy stored tiers (`creator`, `studio`) keep resolving to Plus and Pro through `normalizeTier`.
- Do not publish a discount, lifetime deal or pack price until the matching Stripe/App Store product exists.

## 6. Metrics and definitions

Use the definitions already used by the weekly review. If an event does not exist, add it before putting the metric on a dashboard.

| Metric | Definition | Target |
| --- | --- | --- |
| Landing to app | `open_kinora_click` / `landing_view` | at least 25% |
| Activation | new IDs with `first_look_applied` and `first_export` | at least 35% |
| Checkout conversion | purchases / `checkout_start` | at least 50% |
| Monthly churn | churned payers / payers at month start | under 6% |
| Sign-up to paid | paid within 30 days / sign-ups | at least 2% |
| LTV to CAC | lifetime value / acquisition cost, by channel | at least 3 |
| Support first reply | median time to first reply | 24 hours or less |
| CI health | failed runs on `main`; LUT hash re-approvals | 0; every re-approval explained |
| Looks sync | successful sync requests / attempted sync requests | no unexplained 5xx or silent data loss |

Targets are goals, not claims. Marketing copy may only use measured results with a date and method.

## 7. Weekly rhythm

- **Monday, 30 minutes:** weekly operating review (section 9).
- **First Monday of the month:** monthly business review (section 10), replacing that week's weekly review.
- **Any weekday morning:** releases (section 11). No production deploy on a Friday.
- **Anytime:** incidents (section 14). Contain first, investigate second.

## 8. Decision rights

- The founder approves production releases, price changes, legal text, look-name renames and anything that changes the privacy story.
- Agents may investigate, draft, branch, test and prepare PRs. They follow `AGENTS.md` for commits and pushes.
- A rollback or a feature shutdown can be decided immediately by the person on call; explain it in the next review.
- If a decision needs a real-world value (legal entity, address, tax registration, Stripe ID), leave a clearly marked TODO. Do not invent it.

---

## 9. Playbook: weekly operating review

Use `docs/ops/weekly-review.md`. The founder reads; an agent can fill the numbers before the meeting.

Inputs: `/admin` event counts, Stripe, App Store Connect, support inbox, CI runs, sync errors.

Agenda:

1. KPIs against target.
2. Tracker: done, slipped, blocked; one owner and one date per action.
3. Incidents and risks.
4. Support summary: tickets by tag, top three requests, any question asked three times.
5. Decisions needed from the founder (maximum three).

Output: a short note with owners and dates. Do not rewrite the roadmap in the weekly review unless something is genuinely urgent; use the monthly review for re-scoring.

## 10. Playbook: monthly business review

Use `docs/ops/monthly-business-review.md`.

Cover:

- P&L against budget, cash and runway;
- unit economics: ARPU, gross margin, churn, conversion, LTV to CAC;
- pricing check: refunds, discounts, any SKU below 75% margin;
- funnel: landing to Develop to first export to plans to checkout to paid;
- backup and restore drill status;
- roadmap re-score (section 16).

Output: the next month's Now list, an updated RICE table, and any founder decisions. Record assumptions next to the numbers.

## 11. Playbook: release and CI gates

The release checklist is `docs/ops/release-checklist.md`. The CI workflow is `.github/workflows/ci.yml`.

Every change must pass:

- `npx tsc --noEmit` (or `npm run check`);
- `npm run test:server`;
- `npm run test:client`;
- `npm run build`;
- `npm run ci:lut-hashes`;
- `npm run ci:smoke`.

Colour-core changes also run `npm run test:color`. The Claude-handoff import step runs it every time, as required by `AGENTS.md`.

Additional gates:

- **LUT byte identity:** a change that alters exported colour on purpose must re-approve the hashes with `npx tsx scripts/ci/lut-hashes.ts --update` and explain which looks changed and why. Otherwise fix the regression.
- **Validation kit:** any change to `client/src/lib/lab/`, the LUT writers or the packs must pass `npx tsx scripts/validate-roundtrip.ts --selftest`, rebuild the kit with `npx tsx scripts/validation/make-kit.ts --out <folder>`, and pass the Resolve round-trip (mean delta E00 at most 1.0, worst patch at most 3.0). Rebuild packs when the engine changes and explain the hash diff.
- **Schema:** additive only (new tables or nullable columns). No drops or renames in the same release.
- **Changelog and version:** add an Unreleased entry and bump `package.json` before tagging.

Release on a weekday morning. The founder approves the production deploy. If a check cannot run because it needs a secret or network, say so in the PR; do not fake it.

## 12. Playbook: support and help centre

Use `docs/ops/support-macros.md`. Tag every ticket **bug**, **how-to**, **request** or **billing**.

First-reply targets:

- paid plans: 1 business day;
- Free: 2 business days;
- billing or locked accounts: same business day;
- security reports: 24 hours.

Rules:

- A question asked three times becomes a help-centre entry at `/help`. Link the entry in the reply.
- Never ask a user to send a photo or clip to reproduce a bug. Use a sample asset or a synthetic test case. Photos and clips stay on the user's device.
- Do not promise a feature or a date that is not in section 16.
- For privacy, billing or legal questions, use the approved policy text; do not improvise.

## 13. Playbook: deploy and rollback

Deployment details are in `docs/DEPLOY.md`. The short version:

1. Merge to `main` only after the CI gates pass.
2. Render builds, runs the pre-deploy schema step and checks `/api/health`.
3. Run the smoke test in `docs/DEPLOY.md` section 5 on the live site.
4. Watch logs, Stripe and `/admin` for an hour.

Rollback:

1. Render -> the last good deploy -> **Rollback**.
2. `git revert` on a branch, PR and merge so `main` matches what is running.
3. If a feature flag covers it, turn the flag off instead.
4. Record what happened in the weekly review; if users were affected, follow section 14.

Never deploy a schema change without a current backup. Never put secrets in git; use the host's environment.

## 14. Playbook: incidents, backups and restores

Use `docs/ops/incident-response.md` and `docs/ops/backup-restore.md`.

Incident steps:

1. **Contain:** roll back, turn off the feature, rotate the key.
2. **Assess:** what broke, since when, who and what data were affected.
3. **Notify:** affected users without undue delay; the regulator within 72 hours if EU personal data is at risk (ask a lawyer).
4. **Write it up:** a one-page post-mortem within five days.

Keep a UTC log while it happens: time, what you saw, what you did. The founder decides on rollbacks, user notices and legal steps.

Backup policy:

- daily database backups with at least seven days' retention;
- a monthly export to the founder's own encrypted storage;
- a restore test every quarter;
- no photos or clips in the database; saved looks and preferences are the account data;
- if sync is down, local Looks remain usable. Do not block the app on a sync request.

## 15. Playbook: finance and pricing

Track revenue, refunds, hosting, tools, contractors and marketing in the monthly review. Do not publish revenue, user counts or growth claims without a measured source and a date.

Pricing rules:

- Display prices and limits come from `shared/tiers.ts`.
- Charged amounts come from Stripe Price IDs (web) and App Store/RevenueCat products (iOS).
- A price change updates both, plus tests and docs, in one release.
- Refunds follow the published policy. A refund is a support action, not a reason to change the product silently.
- Keep at least 75% gross margin on every SKU; investigate anything below it in the monthly review.

## 16. Roadmap and prioritisation

This is a Now / Next / Later plan, not a promise of dates. Re-score it at the monthly review. A lower RICE score can still ship if it unblocks a higher one or removes a correctness/privacy risk.

### Now

1. **Portable Looks backup/restore.** One file for all saved looks plus categories, favourites and hidden looks. Photos and clips are never included. Restore merges by content hash and maps preferences to the imported looks.
2. **Offline/PWA caching.** Replace the old `chromatic-v1` service worker. Cache the app shell and static assets; never cache authenticated API responses. Show the sync state when offline.
3. **Branding and docs cleanup.** Remove remaining CHROMA naming from current docs, keep the old material in `docs/archive/`, and make `npm run test:color` the documented colour test.
4. **CI follow-through.** Add `npm run test:color` to CI when the next workflow change lands, so the documented gate is enforced.

### Next

1. **Saved and custom looks in community posts.** Attach a saved look by reference or content hash; never upload the user's photo to attach it.
2. **Performance and code splitting.** Keep the landing route small and load heavy decoders, video, zip and Look Lab code only when used. Add a size budget to CI.
3. **Mobile polish.** Tap targets, keyboard handling, camera recovery and a clean install-to-home-screen flow on real phones.

### Later

1. **iOS TestFlight/App Store readiness.** Complete the review checklist, screenshots, privacy labels and purchase testing.
2. **Japanese/localisation coverage.** Extend the existing dictionary to the help and legal pages only after the English legal text is approved.
3. **Deeper video workflows.** Only after the current export path is measured on real phones.

### RICE table

Reach is a relative planning estimate (1 to 10), not a user count. Impact is 0.25 to 3. Confidence is 0 to 1. Effort is person-weeks. Score = (Reach x Impact x Confidence) / Effort.

| Item | Reach | Impact | Confidence | Effort | Score |
| --- | ---: | ---: | ---: | ---: | ---: |
| Portable Looks backup/restore | 8 | 2.0 | 0.90 | 1.5 | 9.6 |
| Offline/PWA caching | 9 | 2.0 | 0.85 | 2.0 | 7.7 |
| Saved looks in community posts | 5 | 1.5 | 0.70 | 2.0 | 2.6 |
| Performance and code splitting | 7 | 1.5 | 0.70 | 3.0 | 2.5 |
| Japanese/localisation coverage | 4 | 1.0 | 0.80 | 2.0 | 1.6 |
| iOS TestFlight/App Store readiness | 4 | 2.0 | 0.60 | 4.0 | 1.2 |

Replace the estimates with measured reach when the analytics support it. If a Now item slips, move it explicitly rather than silently adding work to the same month.
