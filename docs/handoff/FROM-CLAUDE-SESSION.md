# Handoff: Claude Code session → OpenCode

Written 3 December 2026 from `~/Downloads/Kinora/kinora-app` on the Mac (Claude Code desktop app).
From now on OpenCode owns the project. This file carries everything from the Claude sessions that is not already in the code, `AGENTS.md` or `docs/OPERATING_PLAN.md`.

Read in this order: `AGENTS.md` → this file → `docs/OPERATING_PLAN.md` (section 16 is the product roadmap) → `docs/DEPLOY.md`.

## 1. Where the repo stands

- `main` is at `f7b8f63` and has everything. `claude/ios` was fast-forwarded to it. Nothing from Claude is unpushed.
- Merged from Claude in November: PRs #6–#10 (admin accounts, Lightroom, free exports, Shared roll, roll develop alerts, compression + roll thumbnails, roll-again + retention).
- Merged from OpenCode since: `.kinora` look format, account look sync, operating plan, design-guide refresh.
- The old `claude/*` branches (`shared-roll`, `roll-alerts`, `lighter-bandwidth`, `retention`) are fully merged and can be deleted.
- Three clones exist: the PC (`C:\Users\abdul\Documents\Default Project\kinora-app`), the Mac OpenCode clone (`~/Desktop/kinora-app`) and this Mac Claude clone (`~/Downloads/Kinora/kinora-app`). GitHub is the only channel between them: always `git pull --rebase` first.
- **GitHub Actions does not run.** Every job fails in ~3 s: "recent account payments have failed or your spending limit needs to be increased". Founder must fix billing. Until then run the full suite locally before every push.

## 2. What the Claude sessions built (all on `main`)

| Area | What it does | Where |
| --- | --- | --- |
| Shared roll | Friends join one roll by invite link/QR, add frames; nobody sees a frame until it develops (host's time or "Develop now"); then everyone gets every frame through the roll's look, contact sheet, reveal video, save photos. Free hosts 1 roll at a time, Plus/Pro unlimited, joining always free (`sharedRolls` in `shared/tiers.ts`). Max 20 people, 12/24/36 frames. Frames are resized to 2048 px and metadata-stripped on the server; 480 px thumbnails for the grid. | `server/features/rolls/*`, `client/src/pages/rolls/SharedRolls.tsx`, `client/src/lib/rolls.ts` |
| Roll alerts | "Your roll developed" email (once per roll, never to the host who tapped Develop, skips unsubscribed), a 60 s sweep for timed rolls, Home cards, NEW badge, "you haven't shot yet" nudges. | `server/features/rolls/notify.ts`, `DarkroomHome.tsx` |
| Roll again | On a developed roll, anyone starts the next roll with the same people; others get an invite (Home card, Join / Not this time, one email), never an auto-join. | rolls routes `again/accept/decline` |
| Retention | One "active day" per signed-in user per UTC day (no content). `/admin` → Retention: active today/7/28 days, and by sign-up week: exported on day 1, back in week 1 (days 1–7), back in week 4 (days 22–28). Admins excluded; deleted with the account. | `server/features/retention/*`, `AdminRetention.tsx` |
| Bandwidth | Build writes `.br`/`.gz` copies of text assets (`scripts/precompress.mjs`); server serves them by Accept-Encoding. First visit 3.5 → 2.6 MB. | `server/utils/precompressed.ts`, `server/vite.ts` |
| Free exports | Photo and video quality is free on every plan (full res, 16-bit, any length, 4K, multi-photo export). Plus/Pro sell LUTs, Look Lab, more LUT formats and hosting more shared rolls. | `shared/tiers.ts`, `Upgrade.tsx` |
| Lightroom | Every look exports as a Lightroom/Camera Raw enhanced profile (`.xmp` with an embedded 32-point RGB table), checked against a port of a reference decoder. "Works with 20+ apps" list on the landing page. | `client/src/lib/lab/lrprofile.ts`, `supportedApps.ts` |
| Admin | Accounts list + CSV in `/admin` (no passwords/phones). | `server/features/admin/governance.ts`, `AdminFounder.tsx` |

## 3. Rules the founder set (keep them)

- Never merge to `main` or force-push `main` without the founder's explicit OK. Never commit `.env` or secrets. (This is stricter than `AGENTS.md`'s "push to main after the checks pass": ask the founder which applies before pushing to `main`.)
- No film-brand names in UI copy (internal ids like `film-500t` are fine; `client/src/lib/copy-lint.test.ts` enforces claims).
- Photos stay on the device. The only server uploads are community posts and shared-roll frames, and only what the user explicitly adds.
- One branch per phase, small commits, tests green before each commit; after each phase stop and give the founder a short report and a test link.
- Prices: Plus $4.99/mo or $39.99/yr, Pro $9.99/mo or $79.99/yr, Starter pack $24.99, Cine Print $49.99 (display values in `shared/tiers.ts`; Stripe charges what the Price IDs say).
- Keep Kinora separate from any work accounts or repos. The Vercel team "ViralAd Tech" is the founder's client/work account: do not deploy Kinora there.
- **Any 3D work (transitions, titles, renders) is made in Blender**, scripted with `blender -b -P script.py`. Blender 5.3.0 is installed on the Mac at `/Applications/Blender.app` (`blender` on PATH). Mac is an Apple M3 with 8 GB RAM: use EEVEE and short 1080p renders.
- Never put the founder's email or phone in code; local admin emails live only in the untracked `.claude/launch.json` / env.

## 4. Hosting: not live yet

- There is no permanent site. Claude ran the production build from the Mac through a free Cloudflare quick tunnel; those links expire and are dead now.
- Plan (`render.free.yaml`, `docs/DEPLOY.md` §0): Render web service + Neon free Postgres + Cloudflare R2 + Resend + a free cron. The founder must sign in to Render (Claude's Render connector was unauthorized).
- Load test on 19 Nov (production build, 50 users, 10 rolls, 250 uploads, 2,500 photo views, 0 failures): upload ≈ 245 ms CPU/frame (the heavy path), peak 279 MB RAM. 200 users/month fit the free plans; at ~1,000 the Neon free compute hours (100 CU-h/month) likely run out. **Recommend Render Starter ($7/mo)**: the free plan sleeps after 15 min and has 0.1 CPU, so uploads take ~3 s each. Render's free bandwidth is 5 GB/month, then $0.15/GB.
- **R2 is required before Shared roll goes public.** Without it, roll frames are stored in Postgres and fill Neon's free 1 GB after ~1,000 frames.
- The iPhone app's fallback server is still `https://chroma-lab-preview.onrender.com` (`client/src/lib/native/platform.ts`, `API_BASE`). Point it at the real host (or set `VITE_API_BASE`) once Render is up.
- Cost estimate: ~$7/mo (Render Starter) + ~$12/yr domain + $99/yr Apple Developer ≈ $195/yr; everything else on free tiers at launch.

## 5. Not verified yet

- Shared roll on real phones with real people (only tested in a browser with throwaway accounts).
- Lightroom `.xmp` profiles inside real Lightroom/Camera Raw (only the reference-decoder round trip).
- Any email actually delivered (no `RESEND_API_KEY` yet; sends are logged only).
- The iPhone share-sheet export flow and the Capacitor build.

## 6. Product backlog (engineering)

The roadmap of record is `docs/OPERATING_PLAN.md` §16 (Now: portable Looks backup/restore, offline/PWA caching, branding cleanup, `test:color` in CI). Add these Claude-session items to it:

1. Point the iOS `API_BASE` fallback at the real host (after Render).
2. Shared roll follow-ups: save a developed roll's frames to the Library in one tap (exists) → add "share roll as link" for people not in it (read-only, opt-in); test the whole flow on two phones.
3. Look strength up to 200% (Lightroom profiles already carry `max amount 2.0`).
4. Video editor timeline (not started).
5. Paid-feature fake doors (waitlists) for "Sell your looks" and "Order prints" to test willingness to pay before building.
6. Kinora film-titles pack for Resolve (film-gate captions, frame counters, date stamps) and 3D transitions **made in Blender**: film-strip flip, gate fly-through, contact-sheet fold, canister pour, light-leak prism. Render as clips (alpha or full-frame) for Resolve; the existing 96-clip FX pack is 2D.
7. Retention ideas not built: "look of the day" on Home, "one year ago" resurfacing (on-device), weekly themes in community.

## 7. Marketing and launch tasks

The live tracker is the Claude artifact **Kinora Launch HQ** (claude.ai, private to the founder; OpenCode cannot open it). It was re-planned on 20 Nov: the 30-day run starts Mon 23 Nov. Nothing has been checked off since, so most items below are now overdue. Treat this list as the copy of record in the repo and update it here.

### Founder-only blockers (in order)

1. Re-read the employment agreement (invention assignment, moonlighting), then ask the employer in writing to confirm Kinora is the founder's; book a 1-hour employment/IP lawyer if unclear (~$350–$450). Nothing public until ownership is confirmed. (due 25–27 Nov; milestone 14 Dec)
2. Fix GitHub billing so CI runs (due 25 Nov), then protect `main` with required checks.
3. Register kinorafilm.com and claim @kinorafilm on TikTok, Instagram, YouTube and X.
4. Enrol in the Apple Developer Program ($99/yr), then the App Store Small Business Program (15%).
5. Hosting: Render Blueprint from `Maleek23/kinora-app` `main` (`render.free.yaml`), Neon DB, R2 bucket + `npm run packs:upload`, Resend (domain, `RESEND_API_KEY`, `EMAIL_FROM`, `POSTAL_ADDRESS`), free cron to `/api/cron/email`, env vars, support mailbox, custom domain.
6. Stripe: Plus/Pro products and prices, packs + Founder lifetime, webhook (incl. `invoice.paid`), customer portal. Test mode first (`docs/STRIPE_SETUP.md`).
7. Run a real Shared roll with 3–5 friends and film it (first real-phone test and first Shared-roll short).
8. Trademark clearance by an attorney (US/EU/UK/JP, classes 9/41/42) before any brand spend or App Store listing; then hire the brand designer (~$2.2k).
9. Film validation: order ECN-2 35 mm film + colour chart, pick a lab, shoot the paired film/iPhone/Osmo session; run the Resolve round-trip kit on a Mac.
10. Fill the press kit; lock the brand voice.

### Content calendar (8 weeks, Mon 23 Nov → Sun 17 Jan)

Weekly, every week W1–W8:
- **Agent (Monday prep):** hook-log + cost-per-sign-up summary, the week's retention numbers from `/admin` → Retention, YouTube outline, captions for the week's shorts. Flag any paid line above **$2.75 per sign-up**.
- **Agent:** 1–2 Help/SEO articles for founder review. Topics in order: Getting started with Develop; Install a LUT in DaVinci Resolve free; Apple Log → Rec.709 → film look; Exporting LUTs (sizes/formats); Halation in Resolve free; Film grain in Resolve free; DJI D-Log M LUT order; Osmo Action 5 Pro grading; .cube LUT in CapCut; Free film LUT for Resolve; LUT not working in Resolve (6 fixes); Tungsten night look; Bleach bypass look. Plus: free film looks in Lightroom.
- **Founder:** 3–5 shorts (TikTok/Reels/Shorts, licensed in-app sound, log in the hook log), one YouTube tutorial (~7 h), 15 min/day helpful Reddit comments (r/davinciresolve, r/colorists, r/videography, r/iphonephotography, r/dji; no links until a sub allows it), 1 h affiliate/creator outreach (the founder sends; agents never contact anyone).
- Paid tests: UGC hook tests T1/T2/T3 ($200 each, W3/W5/W7), $75 boosts of the best organic short (W4/W8). Stop any test above $2.75 per attributed sign-up (`/admin` → Channels).

Agent items due now: the new ad + short set (Shared roll: "We shot a roll together. It develops tomorrow."; Lightroom: "Free film looks inside Lightroom"; "Full-res film export, no paywall"; 3 scripts + captions + 4 static ads; own or licensed footage only, no film-brand names) and the Lightroom Help article + YouTube outline.

### Milestones

M1 review (22 Dec: 5 tutorials, ~9 articles, ~24 shorts, T1–T2 read) · M2 re-run the marketing model with real data (4 Jan) and brand kit (8 Jan) · M3 referral program on (11 Jan; built, `REFERRALS_ON=false`) · M4 affiliate codes for every active creator (8 Mar) · Tokyo shoot (1 Mar) and launch film cut (5 Apr) · M5 launch drafts: Product Hunt, Show HN, App Store listing, Apple Search Ads keywords (8 Apr) · M6 submit to App Store (26 Apr) · M7 launch week ~10–16 May 2027, then ~80% of ad budget to Apple Search Ads exact match (~$400/mo, pause keywords above $2.75/sign-up).

### KPIs

Activation (exported on day 1) ≥ 35% · back in week 1 / week 4: 30% / 20% in beta · waitlist 100 in month 1, 500 by month 3 · uptime ≥ 99% (after Render) · weekly posts 3–5 with saves+shares ≥ 2% of views · cost per sign-up ≤ $2.75.

## 8. Claude artifacts the founder can open (private links)

OpenCode cannot read these; the founder can export anything needed into the repo.
Launch HQ (tracker) https://claude.ai/artifact/FhU54x4WwumgdjTQUMvK5X · Kinora HQ (index of pages) https://claude.ai/artifact/9hgRcqwyzr25rDQVDAhuYP · Growth Plan https://claude.ai/artifact/JQKF18QKzxYojj1AqC73WH · Operating Plan (artifact) https://claude.ai/artifact/DRggM3cz7PVw3d9huCZjq8 · Press Kit https://claude.ai/artifact/8b4vcMvz38rrTjMSwqyXn2 · FX Pack (96 clips, 80 sounds) https://claude.ai/artifact/LJXHyQ9d2SZLCCdf1BYaQV · Darkroom prototype https://claude.ai/artifact/4NYLtz7LJx928VvnEDnPxC · Film Library (share-safe) https://claude.ai/artifact/6Sp7cxGZKDbsbEenVoLCPR.

Files the tracker calls `scratchpad/...` (outreach CSVs, clips, film-order notes, validation kit) lived in Claude session folders and may be gone; the founder has the copies that were sent in chat.

## 9. Checks to run

`npm run check`, `npm run test:client`, `npm run test:server`, `npm run test:color`, `npm run ci:lut-hashes`, `npm run build && npm run ci:smoke`. On the PC use `npm.cmd`. Last Claude-side run (20 Nov): server 96/96, client 66/66, colour 26/26; the PC reported 104/104 and 79/79 on 30 Nov after its own additions, and the same numbers passed on this Mac on 3 Dec (`check` clean, colour 26/26).
