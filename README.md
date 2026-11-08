<div align="center">
  <h1>Kinora</h1>
  <h3>Film emulation and colour for photos and video, on your phone or desktop.</h3>
  <p>Shoot or import, develop through film looks with real negatives, prints and lab processing,<br/>then take the look into any editor as a LUT.</p>
  <p>
    <img alt="React 18" src="https://img.shields.io/badge/React-18-111110?style=flat-square&logo=react" />
    <img alt="TypeScript" src="https://img.shields.io/badge/TypeScript-5.6-111110?style=flat-square&logo=typescript" />
    <img alt="Vite" src="https://img.shields.io/badge/Vite-5-111110?style=flat-square&logo=vite" />
    <img alt="Node" src="https://img.shields.io/badge/Node-20%2B-111110?style=flat-square&logo=node.js" />
    <img alt="Status" src="https://img.shields.io/badge/status-active_development-1b4d3e?style=flat-square" />
  </p>
</div>

---

## What Kinora does

Kinora is a phone-first film and colour app. Everything runs in the browser: photos and clips stay on the device, and the WebGL renderer draws the same picture you export.

| Place | What it's for |
| --- | --- |
| **Shoot** (`/shoot`) | The camera: shoot through a look live, in single shots, rolls, reels or a one-clip-a-day diary. |
| **Develop** (`/lab`, `/develop`) | The editor for photos, RAW (DNG) and video: looks, grade, Print Lab, skin, texture, crop, device preview, before/after. |
| **Look Lab** (`/studio`, `/look-lab`) | Match a look from reference stills, a clip, or a before/after pair. |
| **Looks** (`/looks`) | Every look in one place: Kinora's film looks and your own. Favourite, sort, hide and export them, compare up to six side by side on many photos (`/looks/compare`), and share a recipe card of what's inside a look. |

### The engine

- **Film looks** built on characteristic-curve film data: a camera negative printed onto a print stock (or lab-scanned), with Kinora's own names for every negative and print.
- **Print Lab**: any negative through any print, push/pull development, bleach bypass, pre-flash, print density and printer lights.
- **Grade**: exposure, white balance, colour wheels (CDL), log contrast, HSL, split toning, curves.
- **Skin**: protect, deep skin detail, skin line and auto balance, so faces stay believable under any look.
- **Texture** (photo and video, not in LUTs): grain by gauge (8 to 65mm, smooth or crystal), halation, bloom, light leaks with a headroom LUT so strong leaks roll off on the film's shoulder, diffusion filters, lens and camera-body character.
- **Exports**: finished photos (JPEG, PNG and TIFF up to 16-bit, tiled at full size), finished video, `.cube` (33/65), HALD, camera-log LUTs for DaVinci Resolve (simple or DWG colour-managed projects), `.kinora` look files and recipe cards (PNG, 1080×1350 or 1080×1920).

See [docs/LAB.md](docs/LAB.md) for Develop in detail and [docs/IOS.md](docs/IOS.md) for the iOS shell.

---

## Run it locally

```bash
npm ci
cp .env.example .env      # set SESSION_SECRET at least
npm run dev
```

Open **http://localhost:5000** (or the `PORT` you set).

> **Windows note.** The npm scripts use POSIX `NODE_ENV=...` syntax. In PowerShell, start the server directly:
>
> ```powershell
> $env:NODE_ENV="development"
> npx.cmd tsx server/index.ts
> ```

### Environment

| Variable | Required | Purpose |
| --- | :---: | --- |
| `SESSION_SECRET` | Yes | Signs session cookies; the server refuses to boot without it. |
| `ADMIN_EMAILS` | No | Comma-separated operator allowlist; these accounts run as Pro. |
| `DATABASE_URL` | No | Any Postgres (Render, Neon, Docker) via Drizzle. Unset uses `data/storage.json`. |
| `PGSSLMODE` | No | `require` for TLS to an external Postgres. |
| `DATA_DIR` | No | Override the local store directory. |
| `RESEND_API_KEY` | No | Password-reset and delivery email. |
| `STRIPE_SECRET_KEY` | No | Billing checkout. |
| `STRIPE_WEBHOOK_SECRET` | No | Stripe webhook verification. |
| `STRIPE_PRICE_*` | No | Stripe Price IDs per plan; see `.env.example`. |
| `PUBLIC_URL` | No | Public origin for emails, sitemap and checkout, e.g. `https://kinorafilm.com`. |
| `SUPPORT_EMAIL` | No | The contact address shown in the app and emails (placeholder `support@kinorafilm.com`). |
| `EMAIL_FROM` | No | Sender for Resend email; its domain must be verified in Resend. |
| `TRUST_PROXY` | No | Proxy hops in front of the app (default 1). |
| `PORT` | No | Defaults to `5000`. |

The session cookie is `Secure` only when the request came in over HTTPS (read from the host's proxy), so `npm start` on `http://localhost` keeps you signed in and a deployment behind HTTPS gets secure cookies with no setting.

Deploying: see [docs/DEPLOY.md](docs/DEPLOY.md) (Render Blueprint or Docker).

If you use Postgres, push the schema once with `npm run db:push`.

### Scripts

| Command | What it does |
| --- | --- |
| `npm run dev` | Development server (Express + Vite). |
| `npm run build` / `npm start` | Production build and server. |
| `npm run check` | TypeScript check. |
| `npm run ci:smoke` | Headless browser smoke test against a running server (see `scripts/ci/`). |
| `npm run ci:lut-hashes` | Bakes a subset of looks and compares them with the approved hashes. |
| `npm run packs -- all --out <dir>` | Builds the downloadable LUT packs (Resolve, DJI, Cine Print). |
| `npm run landing:media` / `npm run landing:check` | Re-renders the landing page pictures through the current engine, and checks the counts the page states. |

---

## Project layout

```text
chromatic-lut-tool/
├── client/
│   ├── public/media/            Landing renders, sample photos for Compare, reference images
│   └── src/
│       ├── lib/lab/             The engine: pipeline (looks, film, Print Lab), renderer (WebGL),
│       │                        texture, skin, grade, exports, reel, compare, recipe cards
│       ├── pages/lab/           Develop and Shoot
│       ├── pages/looks/         Looks, Compare, recipe cards
│       ├── pages/studio/        Look Lab
│       └── pages/info/          Landing and guides
├── server/                      Express API, accounts, LUT tools
├── packages/color-core/         Dependency-free colour science core and tests
├── shared/                      Types and plan limits shared by client and server
├── scripts/                     LUT packs, landing media, validation
└── ios/                         Capacitor iOS shell
```

---

## Verification

```bash
npm run check
node --test "packages/color-core/test/*.test.ts"
```

LUT packs are deterministic: building them twice from the same commit gives byte-identical `.cube` files, which is how engine changes that shouldn't touch colour are checked.

## Credits

Landing and sample pictures use Tears of Steel (CC BY 3.0, Blender Foundation), CC0 RAW files from raw.pixls.us and CC0, public-domain and CC BY photos from Wikimedia Commons, credited where they appear.

---

<div align="center">
  <p><strong>Kinora</strong><br/><em>Film, print and texture, in your pocket.</em></p>
</div>
