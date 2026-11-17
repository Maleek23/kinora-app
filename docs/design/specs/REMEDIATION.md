# Kinora audit: source remediation guide

This is the source-code version of the fixes already patched into the built web bundle
(`Kinora-website-fixed.zip`). The bundle patch is a stop-gap: the next build from source will
overwrite it. Every fix below has to land in `Maleek23/kinora-app`.

---

## 0. OpenCode prompt (paste this as-is)

```text
You are working in the Maleek23/kinora-app repository (React + Vite + Tailwind client, Express
server, Capacitor iOS app, shared/ code). Apply the Kinora audit fixes described in REMEDIATION.md.

Rules:
- Create and work on the branch `claude/audit-fixes`, branched from the current default branch.
- Never merge, never push to main, never force-push any branch, never rewrite history on main.
- Never commit secrets: no API keys, Stripe or RevenueCat keys, .env files, tokens or passwords.
  If a fix needs a secret or a real-world value (legal entity, address, Stripe price IDs), leave
  a clearly marked TODO and list it in the PR description instead.
- Do not rename look codes or look IDs (CF-01, film-p400, kodak5207 and so on). Saved looks
  reference them; renames need a lawyer and a data migration (see the FOUNDER section).
- Do not invent legal text, company names or addresses.

Work:
1. For each fix F-01 to F-17 in REMEDIATION.md: grep for the listed strings, find the real source
   file (the "probable area" is inferred from the minified bundle and may be wrong), apply the
   replacement text or logic, and add the listed test. Keep English and Japanese strings paired:
   when you change an English UI string, change its key and value in the Japanese dictionary too.
2. Prices: make one source of truth (Pro yearly $79.99, Starter pack $24.99, Cine Print pack
   $49.99, Plus $4.99/mo and $39.99/yr, Pro $9.99/mo). Every displayed price, the store-products
   table and the "save X%" figure must come from it. "save X%" = floor((12*monthly - yearly) /
   (12*monthly) * 100), computed from USD in every language (33% for Plus and Pro).
3. Run the repo checks and fix what you broke: `npm run test:client`, `npm run test:server`,
   `npm run test:color`, and every `ci:*` script in package.json (`npm run` lists them; ci:packs
   may need network or R2 credentials: if it can't run, say so in the PR, don't fake it).
   Also run the typecheck and the production build.
4. Open a pull request from `claude/audit-fixes` into the default branch titled
   "Audit fixes: prices, false claims, dead ends, Look Lab, titles, LUT scoring". In the body:
   a checklist of F-01 to F-17 with what changed, the test added for each, the output summary of
   each check you ran, and the FOUNDER items (section 3) as unchecked boxes. Do not merge it.
5. Section 4 (performance) is a separate follow-up: open it as a second PR from a separate branch
   `claude/perf-code-splitting` only if step 4 is done and green, again without merging.
```

---

## 1. How to read this guide

**Source:** only the minified bundle was available (one inline 3.2 MB script, esbuild/Vite output).
These source paths appear verbatim in its strings:

- `shared/store-products.ts` (store catalog warning in the RevenueCat purchases code)
- `server/features/lut/paired.ts` (the before/after pair solver, also bundled into the client)
- `client/src/lib/lab/analyzer.ts` and `reference.ts` (Look Lab analyzer)

The rest of the stack, as identified from the bundle: React 18.3.1, wouter (`<Router hook searchHook
hrefs>`), TanStack Query, shadcn/ui on Tailwind, Capacitor (`isPluginAvailable("KinoraCamera")`),
RevenueCat (`VITE_REVENUECAT_IOS_KEY`), Stripe (`STRIPE_PRICE_*` env names), an `i18n` helper
`g("English text")` that looks the English string up in a Japanese dictionary, and a
**preview/artifact build** that adds a hash router shim (`window.__kinoraHash`), an in-browser
fake API (`window.__kinoraLocalApi`, which runs server code such as the Look Lab solver in the
tab) and a claude.ai save bridge (`window.chromaLabSave`). Fixes F-08, F-11 and F-16 live in that
preview layer. Find it with `grep -rn "__kinoraLocalApi\|__kinoraHash\|chromaLabSave" client/ shared/ scripts/ vite*.ts`.

"Probable area" is my best inference; grep first. Every string under **Grep** is copied exactly
from the bundle (in source, quotes may be single, and JSX text may be split across lines: if a
long string doesn't match, grep a distinctive half of it).

**Status key:** ✅ fixed in the web build and needs the same change in source · 📝 source-guide only
(not patched in the build) · 👤 founder decision.

---

## 2. Fixes

### F-01 ✅ Prices agree everywhere (audit P0, claims 23, 24)

**Grep**
- `priceYearly:79` / `priceYearly: 79` and `"$9.99/mo or $79/yr"` (plan config: next to `displayName:"Pro"`, `tagline:"For Resolve and log workflows"`)
- `envVar:"STRIPE_PRICE_PACK_STARTER"` with `price:24`, and `envVar:"STRIPE_PRICE_PACK_CINEPRINT"` with `price:49` (product catalog)
- `pro_yearly:"$79.99"`, `pack_starter:"$24.99"`, `pack_cineprint:"$49.99"` (store display table, already correct: this is the target)
- `month:780,year:5800` and `pro:{month:1580,year:11800}`, `pack_starter:3800` (yen table)
- `toLocaleString("ja-JP")` and the Japanese "charged in US$" note `で決済` (`で決済`)
- `Math.round((1-` (two savings functions: one in the plan config module, one in the pricing helper)
- UI strings: `save {pct}%`, `{price} a month, billed yearly · save {pct}%`, `Yearly · {pct}% less than monthly`, `% less): ` (Help plans answer)

**Probable area**
- Plan config `On = { free, plus, pro }`: `shared/plans.ts` (or `shared/schema.ts`); used by client and server.
- Product catalog `{ pack_starter, pack_cineprint, pro_lifetime }` with `envVar`/`files`/`inside`: `shared/products.ts` (or alongside the plan config).
- Store price table + RevenueCat offering mapping: `shared/store-products.ts` (confirmed path).
- Price formatting/yen helper (`Oc`, `r5`, `ic`, `jb`): `client/src/lib/pricing.ts` (or `client/src/lib/price.ts`).
- Landing pack cards: `client/src/pages/landing*.tsx` (`price:` + "`$${t.price}`", `data-testid="landing-pack-cine"`).
- Terms §4: `client/src/pages/terms.tsx` (`"/year) are subscriptions in US dollars"`).
- Server: Stripe checkout reads `STRIPE_PRICE_*` price IDs. The Stripe Price objects themselves must be $79.99 / $24.99 / $49.99 (👤 FOUNDER: set in the Stripe dashboard, then put the IDs in env, never in git).

**Replacement**
- Plan config Pro: `priceYearly: 79.99`, `price: "$9.99/mo or $79.99/yr"`. Better: delete the hand-written `price` string and derive it from the numbers with one formatter.
- Products: `pack_starter.price = 24.99`, `pack_cineprint.price = 49.99`.
- `store-products.ts` should *import* those numbers rather than restate them (or add the consistency test below).
- Savings, one shared function:
  ```ts
  export function yearlySavingPct(tier: "plus" | "pro"): number {
    const { priceMonthly: m, priceYearly: y } = PLANS[tier];
    return m ? Math.floor(((12 * m - y) / (12 * m)) * 100 + 1e-9) : 0; // Plus 33, Pro 33
  }
  ```
  Use it in both places that currently use `Math.round`, and never compute it from yen.
- Japanese: checkout charges USD, so show USD. The build does this by making the "show yen" switch always false (`t5=()=>!1`). In source, remove the yen table and the `ja-JP` yen path, or keep it behind a flag that is only on when Stripe really charges JPY. Keep the "save" figure identical across languages.
- The landing pack cards build their price with "`$${t.price}`" while the rest of the app uses a formatter; switch them to the shared formatter so all prices format the same way.

**Tests to add**
- `shared` unit: `yearlySavingPct("plus") === 33 && yearlySavingPct("pro") === 33`.
- `shared` unit: for every product key, plan/product config price formatted with the shared formatter `===` the `store-products.ts` display price (catches $79 vs $79.99 forever).
- `client` unit: render the Plans page with `lang=ja`; assert it contains `$79.99` and `33%`, and contains no `¥`.
- Optional server test: `/api/get/config` (or the checkout session builder) maps each product to the env price ID and never hard-codes an amount.

---

### F-02 ✅ "Real film looks" (onboarding, claim 34)

**Grep** `Real film looks for your photos and video, with LUTs ready for Resolve, CapCut and DJI.` and its Japanese value `写真と動画に本物のフィルムルックを。`
**Probable area** the lazy-loaded first-run sheet (`FirstRun` export; classes `fr-title`, `fr-lead`, `fr-steps`), e.g. `client/src/components/onboarding/first-run.tsx`; Japanese dictionary e.g. `client/src/i18n/ja.ts`.
**Replacement**
- EN: `Film looks modelled on real stocks, for your photos and video, with LUTs ready for Resolve, CapCut and DJI.`
- JA: `実在のフィルムをモデルにしたルックを、写真と動画に。Resolve・CapCut・DJI用のLUTもそのまま使えます。`
**Test** a "claims lint" unit test over all English UI strings (or over the i18n dictionary keys) failing on `/\bReal film looks\b/i`. Reuse it for F-12 (banned terms).

### F-03 ✅ "every log camera" (LUT packs page, claim 25)

**Grep** `Kinora looks as LUT files for every log camera, ready to drop into Resolve, Premiere or Final Cut.` (and JA `各ログカメラ用のLUTに`)
**Probable area** the packs page (`data-testid="looks-packs"`), e.g. `client/src/pages/looks/packs.tsx`.
**Replacement**
- EN: `Kinora looks as LUT files for Blackmagic Film Gen 5, Sony S-Log3, ARRI LogC3, Apple Log, DJI D-Log M and Rec.709 video, plus any camera in Resolve through DaVinci Wide Gamut. Ready to drop into Resolve, Premiere or Final Cut.`
- JA: `KinoraのルックをLUTファイルに。Blackmagic Film Gen 5、Sony S-Log3、ARRI LogC3、Apple Log、DJI D-Log M、Rec.709の動画に対応し、ResolveではDaVinci Wide Gamut経由でどのカメラにも使えます。Resolve、Premiere、Final Cutにそのまま入れられます。`
- Better: build the camera list from the pack `files[].label` / `cameras` fields so copy can't drift. For reference, Develop → Export (the log space list `Vi`, ids `davinci-intermediate`, `bmd-film-gen5`, `slog3`, `logc3`, `logc4`, `vlog`, `log3g10`, `clog3`, `clog2`, `flog`, `flog2`, `nlog`, `applelog`, `rec709-camera`) covers 14 encodings; the packs cover the subset above plus DWG.
**Test** unit: every camera named in the packs lede appears in at least one pack's `files[].label`/`hint`.

### F-04 ✅ LUT Convert claims .3dl/.look/.dctl (claim 19)

**Grep** `Turn a .cube into .3dl, .look, .dctl and more, at the grid size your editor wants.` (tools index), `Read a .cube, .3dl or .lut and re-export it as .cube`, `Output: .cube format` and, in the Convert component, the constant `r="cube"` / `targetFormat`.
**Finding** The Convert page hard-codes the target to `cube`. The API (`/api/lut/convert`, and the in-browser stand-in) accepts `cube`, `3dl`, `lut`; there is no `.look` or `.dctl` path in Convert at all (a `.look` writer and an `.xmp` writer exist elsewhere in the bundle). So the claim was false, and the copy was changed.
**Probable area** `client/src/pages/looks/tools/index.tsx` (tools list using `entry: it.convert`) and `client/src/pages/looks/tools/convert.tsx`.
**Replacement**
- EN: `Re-save a .cube, .3dl or .lut as a clean .cube, at the grid size your editor wants.`
- JA: `.cube・.3dl・.lutを、編集ソフトに合ったグリッドサイズのきれいな.cubeに書き出し直します。`
- Later (optional): add a target selector for `3dl` and `lut` (the server already supports them) and only then widen the copy.
**Test** unit: the Convert page's offered target formats ⊆ server-supported formats, and the tools-index body for Convert mentions only formats in that list.

### F-05 ✅ "Up to six looks" on Home (claim 07)

**Grep** `Up to six looks side by side on your photos.` (Home tools card, `testId:"home-open-compare"`), JA `最大6つのルックを`.
**Finding** The audit is half right: the Compare page has two views. The **contact sheet** (where the Home card lands) pins up to four (`cee = 4`) for 2-up/4-up; the **photo grid** really holds six (`kv = 6`, shows "6/6"). The Home card was changed to match the view it opens; the grid's own "six" copy is true and was left alone.
**Probable area** `client/src/pages/home.tsx`.
**Replacement** EN `Pin up to four looks side by side on your photos.` JA `最大4つのルックを固定して、自分の写真で並べて比較。` (Or link the card to `/looks/compare?view=grid` and keep "six".)
**Test** unit: the Home card's number equals the pin limit constant of the view it links to (import the constant, don't hard-code it in the string).

### F-06 ✅ Free FX pack card is a dead end (claim 40)

**Grep** `data-testid":"landing-pack-fx"` / `landing-pack-fx`, `lp-pack--free`, `Free FX pack`, `Get it free`, `Film transitions, light leaks, edge burns and texture plates`.
**Probable area** landing packs section (`function` rendering `lp-packs`), e.g. `client/src/pages/landing/packs.tsx`.
**Replacement** Removed in the build. In source, render the card only when `config.fxPackUrl` is set, exactly as the `/get` hub already does (`e?.fxPackUrl && …`), and link to that URL. If there is no FX pack, delete the card and its strings.
**Test** unit: with `fxPackUrl` unset the landing renders no `landing-pack-fx`; with it set, the card's href equals the URL.

### F-07 ✅ "Questions? See Support" → 404 (claim 41)

**Grep** `href:"/help#contact"` (3: the legal draft banner with `Draft — pending legal review.` / `Questions? See`, and twice in the Refunds page next to `email us from the address on your account (see`).
**Probable area** a shared legal banner component (e.g. `client/src/components/legal-draft-banner.tsx`) and `client/src/pages/refunds.tsx`.
**Replacement** `href="/support"`. `/support` is an existing router alias (`"/support": [help, "contact"]` in the legacy-redirect table) that lands on Help › Contact (with F-08 in place).
**Test** router test: navigating to `/support` renders the Help page with the `#contact` section open and scrolled into view; e2e: clicking "Support" on `/privacy` doesn't show "Page not found".

### F-08 ✅ Anchors are stripped in the hash-router (preview) build

This is the root cause of F-07 and F-09 and of several in-page links (`#plans`, `#contact`, `#dji`, Help topic chips) that opened a 404 or the wrong page.
**Grep** `window.__kinoraHash=()=>""`, `hash:""` in `__kinoraLoc`, `.replace(/#.*$/,"")` (three places: the `yRe` href builder, the global click interceptor `history.pushState(null,"","#"+r.replace(...))`, and the Router `hrefs:` prop), and the hash parser `location.hash.replace(/^#/,"")`.
**Probable area** the preview/artifact entry point (the code that mounts `<Router hook={…} searchHook={…} hrefs={…}>` and installs `document.addEventListener("click", …)`), e.g. `client/src/preview/hash-router.ts` or `client/src/main.artifact.tsx`.
**Replacement** In the hash parser, split `#/path?query#anchor` into `{ p, q, h }`; return `h` from `__kinoraHash` and `__kinoraLoc().hash`; stop stripping `#anchor` in the href builder, the click interceptor and `hrefs`; in the click interceptor, treat `href="#id"` (not `#/`) as in-page: `preventDefault`, push `#<path><query>#id`, dispatch `hashchange`, open the `<details id>` if it is one and `scrollIntoView`. (The Help, You and Install LUTs pages already read `__kinoraHash()` to open and scroll.)
**Test** unit on the parser: `"#/help?x=1#contact"` → `{p:"/help", q:"?x=1", h:"#contact"}`; e2e: `/#/help#dji-dlogm` opens and shows the D-Log M answer.

### F-09 ✅ DJI D-Log M and Apple Log guide links bounce (claim 38)

**Grep** `{slug:"dji-d-log-m",label:"DJI D-Log M"}`, `{slug:"apple-log",label:"Apple Log"}`, and the Help article switch `case"dji-d-log-m":` → redirect to `help(void 0,"dji-dlogm")`, `case"apple-log":` → `help(void 0,"apple-log")`.
**Probable area** the Help router component (`switch` on `params.article`) e.g. `client/src/pages/help/index.tsx`.
**Replacement** With F-08 the redirects land on the existing answers ("How do I use Kinora with DJI D-Log M?", "How do I use Kinora with iPhone Apple Log?"), opened and scrolled into view. Follow-up (KEISUKE P0 #2): real guide pages; until then this is correct.
**Test** e2e: click each Help chip; the matching `<details>` is `open` and in the viewport.

### F-10 ✅ Editor guides: leftover recipes, competitor name, every editor link opens the same page (claim 39)

**Grep** `ugc_ad_cut`, `UGC Ad Cut`, `podcast_cleanup`, `Podcast Cleanup`, `Whisper`, `like Filmbox` (2: the editor guides "Color managed (DWG)" card and the Resolve export target `id:"managed"` explain text: `For DaVinci YRGB Color Managed with a DaVinci WG/Intermediate timeline, like Filmbox.`), `with a step-by-step recipe for each`, and the editor-slug map `{resolve:"resolve",premiere:"premiere","final-cut":"finalcut",…}`.
**Probable area** `client/src/pages/help/editors.tsx` (recipes array, per-editor array with `lutFolder`/`acceptsFormats`/`applySteps`), and the Resolve export targets in `client/src/lib/export/resolve-targets.ts` (or wherever `"Color managed (DWG)"` is defined).
**Bug** `useState(editor && slugMap[editor] || recipes[0].id)` stores an *editor* id in the *recipe* state, so no recipe renders and every editor route shows the same generic page.
**Replacement**
- Remove the UGC Ad Cut and Podcast Cleanup recipes. The build replaced them with "Phone video in CapCut" (export a 33-point Rec.709 .cube, CapCut Adjust → LUT → Import, 70 to 80% intensity) and "Log footage in Resolve" (Simple project, camera-specific LUT, DJI's LUT first for D-Log M); copy them from the build or write better ones.
- Delete ", like Filmbox" in both places.
- Recipe state starts at `recipes[0].id`. Give each per-editor card `id={"editor-" + editor.id}` and, when the route has an editor, scroll to it on mount (or render that editor's card first).
- Subtitle: `… or CapCut — with step-by-step setup for each.`
**Test** unit: rendering `/help/capcut` puts `#editor-capcut` first/in view; banned-terms lint (F-12) includes `Filmbox`, `UGC Ad Cut`, `Podcast Cleanup`.

### F-11 ✅ Look Lab crash: `n0(...).timeout is not a function` (claim 20)

**Root cause** Not an AbortSignal problem. In the preview build, `window.__kinoraLocalApi` routes `/api/look-lab` and `/api/generate-paired-lut` to *server* code running in the tab (`server/features/lut/paired.ts`, the Look Lab analyzer). That code calls `sharp(input).timeout({ seconds: 30 })…`, but the browser stand-in for `sharp` (a small canvas-backed class with `metadata`, `clone`, `resize`, `rotate`, `toColorspace`, `toColourspace`, `removeAlpha`, `ensureAlpha`, `median`, `normalise`, `raw`, `jpeg`, `png`, `toBuffer`) has no `timeout()`.
**Grep** `toColourspace(){return this}` / `toColourspace()`, `normalise(){return this}`, `.timeout({seconds:30})`, `.timeout({seconds:` and `failOn:"none"`.
**Probable area** the sharp shim aliased in the preview Vite config (`resolve.alias: { sharp: … }`), e.g. `client/src/preview/sharp-shim.ts`; callers in `server/features/lut/paired.ts` and the look-lab feature.
**Replacement** Add `timeout() { return this; }` to the shim (it can't enforce a timeout on a canvas op; the server keeps the real one). Then make the shim type-checked against the calls: `class SharpShim implements Pick<import("sharp").Sharp, "timeout" | "resize" | …>` so a new sharp method used on the server fails the build, not the user.
**Result in the build** Look Lab now builds the look entirely in the browser (the analyzer is local here) and shows "What Kinora learned" and "Export LUT…", with no `/api` request and nothing uploaded. On the live site, the XHR path in the Look Lab client already shows clean messages (`Network error. Check your connection and try again.`, `Sign in to build a look.`).
**Tests**
- Static test (server or shared): collect every method chained on `sharp(` in `server/features/lut/**` and assert each exists on the shim.
- e2e (preview build): Look Lab with three reference photos → "Build look" → result card visible, zero `/api` network requests, zero page errors.

### F-12 ✅ Trademark text in CI-07's description

**Grep** `Technicolor` (3 hits: engine look list `"three-strip","Dye Transfer","Cinema","film-5250","Classic dye-transfer Technicolor-era richness: …"`, curation `rn("style-three-strip","cinematic","Old Technicolor richness: ruby reds, deep blue sky, rosy skin."`, Japanese value `昔のテクニカラーの豊かさ`).
**Probable area** the look engine definitions (e.g. `shared/looks/engine-looks.ts`) and the curation list (`client/src/lib/looks/curation.ts`), plus the JA dictionary.
**Replacement** EN `Old dye-transfer print richness: ruby reds, deep blue sky, rosy skin.` and `Classic dye-transfer print richness: saturated primaries, …`; JA `昔のダイトランスファープリントの豊かさ。ルビーの赤、深い青空、血色のいい肌。` Look code `CI-07`, id `style-three-strip` and name "Dye Transfer" unchanged.
**Test** banned-terms unit test over user-facing strings (descriptions, names, i18n values): `/Technicolor|Filmbox|UGC Ad Cut|Podcast Cleanup|Real film looks/i`. Don't scan internal ids (they contain `kodak…`/`fuji…` on purpose until the FOUNDER rename decision).

### F-13 ✅ Page title stuck on "Cine Print pack · Kinora" (P1)

**Grep** ``document.title=r,window.scrollTo(0,0)`` (the `/get/*` page: `` `${g(jn[…].name)} · Kinora` ``, `` `Kinora ${On[…].displayName}` ``, `` `${g("Thank you")} · Kinora` ``) and `document.title=g("Kinora beta")` (the beta page). Neither restores the title, and Privacy, Settings, About, Terms and the help articles set none, so they inherit it.
**Probable area** `client/src/pages/get/index.tsx` and `client/src/pages/beta.tsx`; the app root/router (`client/src/App.tsx`).
**Replacement** The build resets `document.title = "Kinora"` whenever the route *path* changes (a `hashchange`/`popstate` listener), and pages set their own after. In source, add a `useDocumentTitle(title)` hook that sets on mount and restores `"Kinora"` on unmount, use it everywhere `document.title =` is assigned (about a dozen pages), and/or reset in a `useEffect` on `location` in the root.
**Test** RTL/router test: render `/get/cine-print`, navigate to `/privacy`, expect `document.title === "Kinora"`; same for `/beta` → `/terms`.

### F-14 ✅ Check LUT says "Excellent" while reporting banding (claim 17)

**Grep** `label:"Excellent"`, `d.bandingDetected&&(u-=20)`, `Quality Analysis`, `Potential color banding detected`.
**Probable area** the Check LUT page (`Upload LUT for Analysis`), e.g. `client/src/pages/looks/tools/check.tsx` (scoring function inline).
**Replacement** `if (bandingDetected) score = Math.min(score - 20, 79);` so banding can't be "Excellent" (it reads "Good" at best). Optionally move scoring into a pure `scoreLut(analysis)` function.
**Test** unit: `scoreLut({ bandingDetected: true, hasInvalidPoints: false, outOfRangeCount: 0 }).label !== "Excellent"`; also run the audit's `test-banded-33.cube` fixture through it.

### F-15 ✅ Picks: 48 on Looks vs 36 in Develop/Shoot (P1, claim 05)

**Finding** They legitimately differ. Develop and Shoot "Picks" = Kinora's curated list (`curated` looks, 36). The Looks page "picks" count = curated looks + your saved looks + *looks from packs you own* (`packOnly` and owned). The demo account is Pro, which includes both packs, so Looks shows 36 + 12 Cine Print looks (CP-01, 02, 03, 05, 06, 07, 09, 10, 12, 16, 18, 19) = 48, and Cinematic 8 → 20.
**Grep** `picks:se.filter(Z=>!Ee.has(Z.key)&&(Z.kind==="saved"||qL(Z.id,s)))`, the function with `r.packOnly?e.includes(r.packOnly)&&!r.variantOf:!!r.curated`, `{f:"Picks",label:g("Picks"),count:`, and the copy below.
**Probable area** `client/src/pages/looks/index.tsx` and the look strip / curation module (`client/src/lib/looks/curation.ts`).
**Replacement (build)** label it: EN `Kinora's picks plus the looks in packs you own, each shown on a real photo. Tap the dots on a card for its close variants, or turn on All looks for every one.` and `Kinora's picks plus the looks in packs you own, with close variants folded onto each card.`; JA `Kinoraのおすすめと、持っているパックのルックを実際の写真で。…` / `Kinoraのおすすめと、持っているパックのルック。近いバリエーションは各カードにまとめています。`
**Better (source)** one helper `picksFor(user)` used by Looks, Develop and Shoot; either all include owned pack looks (then rename Develop's chip "Picks + packs") or none do.
**Test** unit: `picksFor({ packs: [] }).length === curated.length`; with both packs owned, the Looks count and the Develop chip count are equal (or the labels differ, by design).

### F-16 ✅ Exports fail outside claude.ai; LUTs arrive as .zip (P1, claim 11)

**Finding (new, deploy-blocking)** The artifact save bridge always installs `window.chromaLabSave`. Outside claude.ai there is no `window.claude`, so every export (photo, video, LUT) showed "Saving isn't available in this view. Open Kinora in claude.ai…" and nothing downloaded. Inside claude.ai the host only accepts jpg/png/mp4/zip, so a `.cube` was wrapped in a `.zip`.
**Grep** `window.chromaLabSave=`, `Saving isn't available in this view`, `["jpg","jpeg","png","webp","mp4","webm","zip","txt"]`, `HTMLAnchorElement.prototype.click=function`.
**Probable area** the preview/artifact bootstrap (same place as F-08).
**Replacement** Install the bridge and the `<a download>.click()` override only when `window.claude?.use` exists. Everywhere else the app's own download path runs and the `.cube` is delivered bare (verified: `N-500T_Night_Cine_look.cube`, 33³, downloaded on a plain origin). The native app's own `chromaLabSave` (Capacitor share sheet / Photos) is no longer overwritten either.
**Test** e2e on a plain static server (no `window.claude`): Develop → Export → Export .cube produces a `download` event for a `.cube`; with a stubbed `window.claude`, the bridge receives the save.

### F-17 ✅ Small copy fixes

| Grep | Replace with | Area |
|---|---|---|
| `{n} cinema print looks, timed like a lab print. Folders for Rec.709, Apple Log, DJI D-Log M and DaVinci Intermediate.` | `… DJI D-Log M, DaVinci Intermediate and DWG Color Managed.` (JA `…DaVinci Intermediate、DWG Color Managed用のフォルダ入り。`) (pack ships 5 inputs, claim 26) | landing packs |
| `children:"Creator+"` (LUT formats page, `.3dl` card) | `Plus` (old plan name, claim 42) | `client/src/pages/help/lut-formats.tsx` |
| `<title>Kinora preview</title>` | `<title>Kinora</title>` | `client/index.html` / artifact template |

**Test** the banned-terms lint (F-12) plus `Creator+`.

### Source-guide only (not changed in the build) 📝

| # | Audit item | What to do | Test |
|---|---|---|---|
| S-1 | P1 Translate guides and legal pages to Japanese (Install LUTs, Privacy, Terms, About, Technical, editor guides render English under 日本語) | Wrap these pages' strings in `g()` and add JA values; legal JA only after the lawyer signs the English (👤). | i18n coverage test: every `g()` key used under `client/src/pages/{help,legal}` has a JA value. |
| S-2 | P1 Accessibility | (a) Store-page footer links (Help, Refunds, Terms, Privacy, Try free) are under 24 px tall: give them `min-h-[24px]`/padding. (b) App pages stay light when the OS is dark: the inline theme script toggles `.dark`, but app pages use light tokens; audit `--background` in `.dark`. (c) The audit's "16 icon-only links on Help with no accessible name" is a **false positive**: they are text links inside collapsed `<details>` (innerText is empty while closed). No change needed. | axe-core e2e on `/get/*` and app pages in light and dark. |
| S-3 | Claim 02 copy | `Your photos stay on this device. Nothing uploads unless you export.` → `Nothing uploads. Exports save straight to your device.` | lint |
| S-4 | Claim 08 copy | Landing hero "your iPhone and camera RAW" → "iPhone ProRAW and DNG" (CR3/NEF/ARW/RAF don't open yet, per the FAQ). | lint |
| S-5 | P2 How it works / LUT formats pages | Drop template phrases `Production Ready`, `Professional Toolkit`, `8/10/12-bit precision`, `Extract authentic color grading`; generate the LUT formats tier table from the plan config `formats` arrays. | snapshot of formats table == plan config |
| S-6 | P1 LUT tools privacy on live | `/api/lut/analyze|convert|optimize` exist. Keep Check/Convert/Repair local on live, or name LUT uploads in the Privacy policy. | e2e: no `/api/lut/*` request when using the tools. |
| S-7 | P1 Server-only code in the public bundle | The pair solver and admin UI ship to every visitor. Move the local-API/preview code behind a preview-only entry (see section 4) so the production bundle doesn't include `server/features/**`. | build-size test (section 4). |

---

## 3. FOUNDER items 👤 (not code; do not invent values)

1. **Legal pages (lawyer).** Terms, Privacy and Refunds still contain `[legal entity name]`, `[address]`, `[state or country]` and the banner `Draft — pending legal review.` (grep those exact strings). Needed before selling the Founder lifetime deal or any pack: the entity, its address, governing law, a copyright/DMCA agent, and counsel's review. The banner comes off only after that.
2. **Look-name trademark review (lawyer + data migration).** Codes and IDs were deliberately **not** renamed. For counsel:
   - Display names that echo stock names: E-100D Clean Slide (`film-e100d`, CI-01.c), E-100 Vivid (`film-e100`, CF-02), C-200 Cool Day (`film-c200`, CF-02.d), K-64 Vintage Slide (`film-k64`, CI-01.e), R-100F Neutral Slide (`film-r100f`, CI-01.d), P-160C Crisp (`film-160c`, CF-02.f), P-160S Soft Skin (`film-160s`, CF-01.b), H-400 Pastel (`film-h400`, CF-01.d) and H-400 Paper Print (`film-h400p`, CI-02.l), F-100 Peel-Apart; also P-400 Portrait, V-50 Saturated Slide, N-500T Night Cine, which the audit flagged.
   - Brand names inside internal look/stock IDs: `kodak2383`, `kodak2393`, `kodak2302`, `kodak5203`, `kodak5206`, `kodak5207`, `kodak5213`, `kodak5219`, `kodak5222`, `kodak5250`, `kodak5277`, `kodak5293`, `kodachrome64`, `fuji3513di`, `fujiPro400h`, `fujiPro160c`, `fujiPro160s`, `fujiEterna500`, `fujiEterna500Vivid`, `fujiSuperiaXtra400`, `fujiC200`, `fujiReala`, `fujiNatura1600`, `fujiVelvia50`, `fujiProvia100f`, `fujiInstax`, `fujiFp100c`, `fujiCaDp2`.
   - User-visible brand names in Cine Print negative labels: `Kodak EXR 200T 5293`, `Kodak Vision3 200T 5213`, `Kodak Vision3 50D 5203`, and the Technical notes' Kodak datasheet citations.
   - If renames are approved: a migration plan for saved looks, recipes (`.kinora` files, recipe codes), favourites and Recents that store `k:<id>`, plus an alias table so old IDs keep resolving.
3. **Server-side admin authorization.** `#/admin` renders for the demo user in the preview. Confirm every `/api/admin/*` (e.g. `/api/admin/get-links`, `/api/dashboard/stats`) checks `isAdmin` on the server session, not only in the client.
4. **Confirm the price decision.** $79.99 (Pro yearly) / $24.99 (Starter) / $49.99 (Cine Print) were applied as the default because they match the store config and Apple's tiers. Then make Stripe Prices and App Store Connect / RevenueCat products match, and decide whether Japan is ever charged in JPY (if yes, revisit F-01's "show USD").
5. From the audit, also yours: one domain and a working support inbox with SPF/DKIM (`support@kinorafilm.com` vs the demo `you@kinora.app`); Apple Developer/IAP/TestFlight setup; the Blackmagic Camera test clips; publishing the validation kit; timing real video exports on phones; the dated "January" film comparison promise.

---

## 4. P2: performance (source-only, separate PR)

**Now:** `index.html` is 3.6 MB with every byte of JS inline (1.05 MB gzipped); first paint 1.2 s on localhost and 5.8 s on simulated slow 4G with a 4× slower CPU. The landing page waits for the RAW decoder, video muxer (mediabunny), JSZip, the color engine, WebGL shaders and the Look Lab solver.

**Do:**
1. **Stop inlining.** The single-file output comes from the artifact/preview build. For the deployed site, build normal hashed chunks (`build.assetsInlineLimit` back to default, no single-file plugin) so the browser caches and parallelises.
2. **Route-level lazy loading.** The router already uses `lazy(() => import(...))`-style wrappers, but everything is in one chunk. Make `Develop`, `Shoot`, `Looks/Compare`, `Look Lab`, `LUT tools`, `Help/*`, legal pages, `Get/*`, `Admin` real dynamic imports. The landing (`/welcome`) should load only React, the router and its own section components.
3. **Split heavy libraries** with `build.rollupOptions.output.manualChunks`: `raw` (DNG/TIFF decoder), `video` (mediabunny), `zip` (JSZip), `engine` (color science + shaders), `lab` (Look Lab analyzer + pair solver). Import them on first use (`await import("./lib/raw")` when a DNG is opened, and so on).
4. **Keep server code out of the client.** `server/features/lut/paired.ts` and the in-browser fake API should exist only in the preview entry (`vite.config.preview.ts`), never in the production graph.
5. **Images:** the `media/` set already has AVIF/WebP for some images. Serve AVIF → WebP → JPEG via `<picture>` everywhere, add `width`/`height` and `loading="lazy"` below the fold, `fetchpriority="high"` on the hero only, and cap hero images at ~1280 px wide (~150 KB).
6. **Fonts:** five Google font families load on the landing. Self-host and subset; `font-display: swap`; preload only the hero weight.
7. **Budget, enforced in CI** (`ci:size` or `size-limit`): landing route ≤ 170 KB gzipped JS, any lazy route chunk ≤ 250 KB gzipped, `engine` ≤ 400 KB, total `media/` per page ≤ 600 KB. Lighthouse CI on `/welcome` with Slow 4G + 4× CPU: FCP ≤ 2.0 s, LCP ≤ 2.5 s, TBT ≤ 200 ms. Fail the build on regression.

**Test:** the size-limit check in CI plus a Lighthouse CI run; e2e assert that loading `/welcome` requests no `raw`, `video`, `zip` or `lab` chunk.

---

## 5. Appendix: what was patched in the web build

43 exact-match edits by `fix/patch.py` (each asserted to match exactly once or an expected count) on
`kinora-web-fixed/index.html`; the original `kinora-web/` is untouched. Verified with Playwright
(`fix/verify.cjs`) on iPhone 15 Pro emulation: **43/43 checks pass on the fixed build, 7/43 on the
original**, including 0 console errors on 37 main routes, no network requests while developing or
building a Look Lab look, and a bare `.cube` download outside claude.ai.
