# Kinora design handoff (from Claude)

This is design work, not app code. Commit it to `docs/design/` on a branch; do not merge it into the app source. The short, current contract for app code is [`../../design_guidelines.md`](../../design_guidelines.md).

- `prototype/`: the full-app iPhone prototype (open `index.html` through a local server, e.g. `npx serve prototype`). `tools.js` holds the Develop/Export/Look Lab/Packs/Paywall/Settings screens. `media/` holds real Kinora engine renders plus Natural Earth land data (public domain).
- `nav-map/`: the information architecture (every feature, old to new home).
- `micro-interactions/`: 23 button interactions, with the KButton API proposal.
- `specs/`: IA-SPEC (navigation), STUDIO-SPEC (admin video portal), KEISUKE-TASKS, POSTING-PLAN, CLAUDE-LOCAL-SETUP, and the brag plan.
- `video-posters/`: posters and captions for the 6 social videos. The MP4s are sent separately, because they're too big for git.

The build order is in specs/IA-SPEC.md and in the chat.

- `audit/`: Kinora Reality Check (58 claims vs the real build, plus the P0/P1/P2 fix list).
- `film-library/`: the film stock plan. INTERNAL: contains reference stock brand names; do not publish.
- `film-library-public/`: share-safe film library (no brand names).
- `specs/REMEDIATION.md`: OpenCode prompt + every audit fix for the real code.
