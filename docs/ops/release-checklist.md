# Release checklist

Copy this into the pull request (or a note) for each production release. Deploy on a weekday morning, never on a Friday. The founder approves every production deploy.

**Release:** `vX.Y.Z` · **Date:** ____ · **Commit:** `_______` · **Owner:** ____

## 1. Before merging to `main`

- [ ] One change per PR, with a description, screenshots for UI changes and a "how I tested" line.
- [ ] **CI green** on the PR (`.github/workflows/ci.yml`): type check, production build, LUT hashes, smoke e2e.
- [ ] **LUT hashes:** `npm run ci:lut-hashes` passes. If the PR changes colour on purpose, it re-approves with `npx tsx scripts/ci/lut-hashes.ts --update` and the PR says which looks changed and why.
- [ ] **Validation kit gate** (any change to `client/src/lib/lab/`, the LUT writers or the packs):
  - `npx tsx scripts/validate-roundtrip.ts --selftest` passes.
  - Rebuild the kit (`npx tsx scripts/validation/make-kit.ts --out <folder>`), round-trip it through Resolve, and every look/chart reads PASS (mean ΔE00 ≤ 1.0, worst patch ≤ 3.0). See `docs/VALIDATION.md`.
  - LUT packs rebuilt with `npm run packs -- all --out <folder>` if the engine changed; the hash diff against the last approved packs is explained.
- [ ] **Full e2e gallery** green (Playwright: every public page, sign-up, Develop, exports, Resolve, Look Lab, Looks, Plans, phone width).
- [ ] **Skin-tone check** green for any look or skin change.
- [ ] **Database:** schema changes are additive only (new tables or nullable columns). No drops or renames in the same release.
- [ ] **CHANGELOG.md** has an entry under Unreleased (Added / Changed / Fixed, written for users). On release, rename Unreleased to the version and date.
- [ ] Version bumped in `package.json` (minor for features, patch for fixes).

## 2. Deploy

- [ ] Merge to `main`. Render deploys after the checks pass (`autoDeployTrigger: checksPass`).
- [ ] Render → Events: build, pre-deploy (`drizzle-kit push`) and health check all green.
- [ ] Run the smoke test in `docs/DEPLOY.md` section 5 on the live site.
- [ ] Watch for an hour: Render logs (errors), Stripe dashboard (checkouts, failed payments), `/admin` counts.

## 3. Roll back if needed

1. Render → `kinora` → Events → last good deploy → **Rollback** (about a minute).
2. `git revert <commit>` on a branch, PR, merge, so `main` matches what's running.
3. If a feature flag covers it (e.g. billing via missing Price IDs, `VITE_ENFORCE_ENTITLEMENTS`), turn it off instead.
4. Note what happened in the weekly review; if users were affected, follow `incident-response.md`.

## 4. After

- [ ] Tag the release: `git tag vX.Y.Z && git push --tags`.
- [ ] Tell users who asked for the change (support macro "Shipped").
- [ ] Publish the changelog entry if it's user-visible.

## iPhone releases (additionally)

- [ ] Internal TestFlight → external beta group for at least 3 days → App Store with phased release over 7 days.
- [ ] To roll back, pause the phased release and ship a fix.
