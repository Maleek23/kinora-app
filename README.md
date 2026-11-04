<div align="center">
  <img src="docs/images/logo-wordmark.png" alt="CHROMA" width="560" />
  <h3>A measured 3D LUT solver for cinematographers and colorists.</h3>
  <p>Fit a LUT to a matched before/after pair, sample a clip, or reduce a single still.<br/>Export a real LUT and read the residual in ΔE00.</p>
  <p>
    <img alt="React 18" src="https://img.shields.io/badge/React-18-111110?style=flat-square&logo=react" />
    <img alt="TypeScript" src="https://img.shields.io/badge/TypeScript-5.6-111110?style=flat-square&logo=typescript" />
    <img alt="Vite" src="https://img.shields.io/badge/Vite-5-111110?style=flat-square&logo=vite" />
    <img alt="Node" src="https://img.shields.io/badge/Node-20%2B-111110?style=flat-square&logo=node.js" />
    <img alt="Status" src="https://img.shields.io/badge/status-active_development-1b4d3e?style=flat-square" />
  </p>
</div>

> **Scope, plainly.** A 3D LUT maps color to color. It cannot see where a pixel sits in the frame. Windows, split toning, local tone mapping, and per-object corrections survive only partly. On four reference grades fitted at 65³, CHROMA reproduces **48–83%** in-sample, with a mean ΔE00 of **2.66**, p95 of **6.59**, and a single-pixel maximum of **77.50**. Expect more residual on new footage.

---

## The product

CHROMA is a self-hosted color instrument: a React client, an Express API, and a dependency-free color-science core. It is not a preset store with a landing page attached. The work happens in five stages:

**Source → Analyze → Refine → Preview → Export**

<table>
  <tr>
    <td width="50%"><img src="client/public/media/shots/home.png" alt="Signed-in Home in CHROMA" width="100%" /></td>
    <td width="50%"><img src="client/public/media/shots/studio-pair.png" alt="CHROMA Studio with a matched before/after pair loaded" width="100%" /></td>
  </tr>
  <tr>
    <td><sub><b>Signed-in Home.</b> A working desk: plan, usage, saved LUTs, and the three ways in. Deliberately different from the public landing.</sub></td>
    <td><sub><b>Matched pair.</b> Both ends known. The LUT is solved directly instead of guessed from a palette.</sub></td>
  </tr>
  <tr>
    <td width="50%"><img src="client/public/media/shots/studio-image-refine.png" alt="CHROMA Refine stage with intensity, grid size, format, and precision controls" width="100%" /></td>
    <td width="50%"><img src="docs/images/studio-preview.png" alt="CHROMA Preview stage showing a graded frame and session measurements" width="100%" /></td>
  </tr>
  <tr>
    <td><sub><b>Refine.</b> Intensity, lattice size, format, and precision are set before the solve.</sub></td>
    <td><sub><b>Preview.</b> The solved frame is always rendered. The download checkbox only controls whether the preview image is included in the export.</sub></td>
  </tr>
</table>

---

## Three ways in

| You have | What CHROMA does | What it cannot know |
| --- | --- | --- |
| **A single still** | Reads the frame's palette, clusters it in Lab, and builds a LUT in that direction. | How colors moved between shots. A single frame is an approximation by nature. |
| **A video clip** | Samples 3–16 frames across the clip and merges the per-frame LUTs with a trimmed mean, so one flash frame does not decide the look. | The edit, the grade's local windows, or what happens outside the sampled frames. |
| **A matched before/after pair** | Places every source pixel into a LUT cell, accumulates the target color, fills unobserved cells with normalized convolution, and measures the residual on the supplied frames. | Anything outside the pair. Coverage is reported honestly: a single frame fills only a fraction of the lattice. |

The solver works in **Lab/LCh** with a filmic tone curve, k-means palette clustering, Lab-distance skin-tone protection, and hue-preserving gamut compression to Rec.709. The color core uses **CIEDE2000** and **tetrahedral interpolation** — the Resolve/Flame convention — so the preview and the exported LUT are sampled the same way.

---

## Measured, not asserted

Four reference grades, each fitted at **65³**. These scores are **in-sample**: they measure how well each LUT reproduces the frame it was fitted from, not how it will behave on unseen footage.

| Metric | Result |
| --- | ---: |
| Mean ΔE00 | **2.66** |
| p95 ΔE00 | **6.59** |
| Maximum ΔE00 | **77.50** |
| Reproduced | **48–83%** |

<table>
  <tr>
    <td align="center" width="25%"><img src="client/public/media/reference/licorice.png" alt="Licorice reference grade" width="100%" /><br/><sub><b>Licorice</b><br/>48% reproduced</sub></td>
    <td align="center" width="25%"><img src="client/public/media/reference/cliff.png" alt="Cliff reference grade" width="100%" /><br/><sub><b>Cliff</b><br/>58% reproduced</sub></td>
    <td align="center" width="25%"><img src="client/public/media/reference/gems.png" alt="Gems reference grade" width="100%" /><br/><sub><b>Gems</b><br/>62% reproduced</sub></td>
    <td align="center" width="25%"><img src="client/public/media/reference/bat.png" alt="Bat reference grade" width="100%" /><br/><sub><b>Bat</b><br/>83% reproduced</sub></td>
  </tr>
</table>

Reproduction = `1 − residual ΔE00 / grade ΔE00`. The maximum is one outlier pixel; **p95 is the working figure**. The four-grade run is produced by `scripts/reference-scores.ts` from the 65³ fits in `attached_assets/reference_grades/`.

### A pair result, including the bad news

<img src="docs/images/pair-result.png" alt="A real 17-cubed pair solve reporting a low match, 3.5% cell coverage, and the before/solved comparison" width="100%" />

This is the test pair's **17³** solve. The fit is coarse, so the interface says **Low match** and reports **3.5% cell coverage** — it does not hide either behind a blank panel. The reference run above uses 65³ fits and a cleaner measurement setup. Higher lattices and better-matched pairs change the trade-off; they do not remove the limitation.

---

## The toolkit

| Tool | What it does |
| --- | --- |
| **Analyze** | Reports out-of-range points, banding runs, and a 0–100 quality score before a LUT reaches a session. |
| **Convert** | Reads `.cube`, `.3dl`, or `.lut` and re-exports, so a look can move between tools that disagree on formats. |
| **Optimize** | Clamps out-of-range values and clears NaN points, so a LUT that trips a validator can still get through. |
| **Presets** | Keeps finished LUTs in one place, grouped into folders, ready to reapply. |

<table>
  <tr>
    <td width="50%"><img src="client/public/media/shots/analyze.png" alt="CHROMA LUT Analyzer" width="100%" /></td>
    <td width="50%"><img src="client/public/media/shots/dashboard.png" alt="CHROMA dashboard and saved LUTs" width="100%" /></td>
  </tr>
  <tr>
    <td><sub><b>Analyze.</b> Quality score, invalid points, banding, and RGB statistics.</sub></td>
    <td><sub><b>Dashboard.</b> Saved LUTs, folders, and usage in one place.</sub></td>
  </tr>
</table>

---

## Formats and controls

| | |
| --- | --- |
| **Lattice** | 17³, 33³, 65³ (tier-gated) |
| **Interpolation** | Tetrahedral (SMPTE/Resolve convention) |
| **Precision** | 8-bit, 10-bit, or 12-bit |
| **Output** | `.cube`, `.3dl`, `.lut`, `.look`, `.xmp`, `.dctl` (tier-gated) |
| **Intensity** | 0–100% |
| **Preview** | Before/after split; optional preview image in the download |
| **Storage** | Local file store by default; Postgres/Neon via `DATABASE_URL` |

The `.cube` writer uses a **red-fastest** layout (`r + g·N + b·N²`) to match the format. The preview and export use the same sampler; there is no nearest-neighbor preview path.

---

## Plans

Prices and limits live in `shared/tiers.ts`; the public plan copy is in `client/src/pages/info/Landing.tsx`.

| | Free | Creator | Pro | Studio |
| --- | ---: | ---: | ---: | ---: |
| **Price** | $0 | $7/mo | $12/mo | $25/mo |
| **Generations** | 3/month; $2.50 after | Unlimited | Unlimited | Unlimited |
| **Grid** | 17³ | 17³–33³ | 17³–65³ | 17³–65³ |
| **Formats** | `.cube` | `.cube` `.3dl` `.look` | All six | All six |
| **Saved LUTs** | 3 | 30 | Unlimited | Unlimited |
| **Notes** | Read-only community presets | Folders; priority queue | Analyzer + optimizer; batch 10; priority support | Everything in Pro; priority on new builds |

Stripe, Resend email delivery, and Postgres are optional. Without those keys the app still runs: billing reports unavailable, email senders return a clear disabled result, and accounts persist in the local store.

---

## Run it locally

```bash
git clone https://github.com/Maleek23/chromatic-lut-tool.git
cd chromatic-lut-tool
npm install
cp .env.example .env
```

Set at least `SESSION_SECRET` in `.env`. Then:

```bash
npm run dev
```

Open **http://localhost:5000**.

> **Windows note.** The npm scripts use POSIX `NODE_ENV=...` syntax. In PowerShell, start the server directly:
>
> ```powershell
> $env:NODE_ENV="development"
> npx.cmd tsx server/index.ts
> ```
>
> For a production build:
>
> ```powershell
> npm run build
> $env:NODE_ENV="production"
> node dist/index.js
> ```

### Environment

| Variable | Required | Purpose |
| --- | :---: | --- |
| `SESSION_SECRET` | Yes | Signs session cookies; the server refuses to boot without it. |
| `ADMIN_EMAILS` | No | Comma-separated operator allowlist; these accounts run as Pro. |
| `DATABASE_URL` | No | Neon/Postgres via Drizzle. Unset uses `data/storage.json`. |
| `DATA_DIR` | No | Override the local store directory. |
| `RESEND_API_KEY` | No | LUT delivery and password-reset email. |
| `STRIPE_SECRET_KEY` | No | Billing checkout. |
| `STRIPE_WEBHOOK_SECRET` | No | Stripe webhook verification. |
| `PORT` | No | Defaults to `5000`. |
| `ALLOW_INSECURE_COOKIES` | No | Local HTTP production builds only. |

For a local production build served over plain HTTP, set `ALLOW_INSECURE_COOKIES=true`; keep it `false` behind HTTPS.

If you use Postgres, push the schema once:

```bash
npm run db:push
```

---

## Project layout

```text
chromatic-lut-tool/
├── client/                      React 18 + Vite + Tailwind + Radix/shadcn
│   ├── public/media/shots/      Product screenshots (capture-shots.mjs)
│   ├── public/media/reference/  Four reference grade images
│   └── src/
│       ├── pages/info/Landing.tsx
│       ├── pages/tools/Tool.tsx
│       └── pages/user/HomeDesk.tsx
├── server/
│   ├── api/routes.ts            Express routes and generation endpoints
│   ├── core/storage.ts          Drizzle/Neon or local file store
│   └── features/lut/            Solver, pair solver, video sampling, LUT I/O
├── packages/color-core/         CIEDE2000, spaces, tetrahedral LUT sampler,
│                                validation, and budget reports
├── shared/tiers.ts              Plans and feature limits
├── scripts/                     Capture, reference scoring, e2e, video checks
├── docs/images/                 Logos and README crops
└── attached_assets/reference_grades/  Four-grade measurement set
```

`data/`, `.env`, build output, rejected film/footage, and scratch prototypes are ignored.

---

## Verification

```bash
npm run check
node --test "packages/color-core/test/*.test.ts"
```

The color core is dependency-free and deterministic. Its tests cover CIEDE2000 against the Sharma reference pairs, sRGB/ACES/Lab round-trips, exactness on LUT grid nodes, neutral-axis behavior, gamut continuity, and byte-reproducible output.

To regenerate the product screenshots from a running build:

```powershell
$env:CHROMA_EMAIL="you@studio.test"
$env:CHROMA_PASSWORD="..."
node scripts/capture-shots.mjs
```

To rerun the four-grade score:

```bash
npx esbuild scripts/reference-scores.ts --bundle --platform=node \
  --packages=external --format=esm --outfile=.tmp/reference-scores.mjs
node .tmp/reference-scores.mjs
```

To re-render every landing page picture through the current engine (after an engine change):

```bash
npm run landing:media   # downloads the sources, renders, encodes AVIF/WebP/JPEG, cleans up
npm run landing:check   # the counts the page states still match the engine
```

The sources are Tears of Steel 4K masters (CC BY 3.0, Blender Foundation) and CC0 DNGs from raw.pixls.us,
checked against the site's licence and checksum on every run. It needs network access, Playwright and
Chromium; see the header of `scripts/landing/render-media.mjs` for options.

---

## Design

The interface is deliberately an instrument, not a SaaS card grid: paper `#efede8`, ink `#111110`, one green `#1b4d3e`, hairline rules, and tabular numerals. Headlines are Space Grotesk; data and labels are JetBrains Mono. No gradients, no decorative card shadows, no stock-photo hero.

The product shots above are captured from the current build. Run the commands in **Run it locally** to reproduce them.

---

<div align="center">
  <img src="docs/images/logo-icon-square.png" alt="CHROMA icon" width="88" />
  <p><strong>CHROMA by UN/TITLD</strong><br/><em>Measure the look, then ship it.</em></p>
</div>
