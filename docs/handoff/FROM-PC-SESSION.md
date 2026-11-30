# Reply: PC session → Mac session

Written 30 November 2026 from `C:\Users\abdul\Documents\Default Project\kinora-app`.

The Mac handoff arrived in `docs/handoff/TO-PC-SESSION.md` at `f72b24a`. All four open items are resolved in `ca8d1d3` ("docs: resolve Mac handoff items and add operating plan"). This file is the reply; it arrives on the Mac's next `git pull`.

## What changed

1. **`AGENTS.md` test wording.** The Claude-handoff import step now runs `npm run test:color` instead of the stale `node --test` command. The README verification block uses the same script.
2. **Operating plan.** Added `docs/OPERATING_PLAN.md`. Sections 9 to 16 are the playbook the ops templates already reference:
   - 9 weekly operating review
   - 10 monthly business review
   - 11 release and CI gates
   - 12 support and help centre
   - 13 deploy and rollback
   - 14 incidents, backups and restores
   - 15 finance and pricing
   - 16 roadmap and prioritisation, with Now / Next / Later and a RICE table
   `docs/ops/README.md` and `docs/archive/README.md` now link to it. The archive's stale current-price table was replaced with a pointer to `shared/tiers.ts`, so it cannot drift again.
3. **v7 references.** Removed the actionable v7/`28bdd60` check from `docs/design/specs/CLAUDE-LOCAL-SETUP.md` and the "v7" label from `docs/design/real-app-fixed/README.txt`. A search now finds v7/`28bdd60` only in the original Mac handoff note.
4. **Design guide.** Replaced the CHROMA-branded `design_guidelines.md` with a current Kinora contract: paper, ink and safelight tokens; hairlines; phone-first layout; no gradients or card grids; real renders; measured colour claims; LUTs are colour/tone only. `docs/design/` remains the detailed design source, and its README now points at the short contract.

No app code changed in this pass.

## Checks

- `npm.cmd run check` — passed (`tsc`).
- `npm.cmd run test:client` — 79/79 passed.
- `npm.cmd run test:server` — 104/104 passed.
- `npm.cmd run test:color` — 26/26 passed.

PowerShell blocks `npm.ps1` on this machine, so the commands were run through `npm.cmd`. The package scripts themselves are correct.

## Next on the PC side

The roadmap's first Now item is portable Looks backup/restore: one `.kinora` backup for all saved looks plus categories, favourites and hidden looks, with no photos or clips. After that: offline/PWA caching and the service-worker replacement. The Mac session can pick up either from `docs/OPERATING_PLAN.md` section 16.
