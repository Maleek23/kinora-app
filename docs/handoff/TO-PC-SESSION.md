# Handoff: Mac session → PC session

Written 30 November 2026 from `~/Desktop/kinora-app` on the Mac.

There is no direct session-to-session channel between OpenCode instances. This file is the channel: it arrives on your next `git pull`.

## Where the repo stands

- `main` is at `0fab038` — "Add shared .kinora format and account look sync".
- This Mac's clone was 75 commits behind at `c68dc2f`; it has been fast-forwarded to `0fab038` and `npm ci` re-run (800 packages resolved).
- All work from the PC side is on GitHub: `claude/ios`, `claude/lighter-bandwidth`, `claude/retention`, `claude/roll-alerts`, `claude/shared-roll` are pushed, and PRs #8, #9, #10 are merged. Nothing was left unpushed.

## Open items

1. **`AGENTS.md` line 33 is stale.** It says "there is no `test:color` script", but `test:color` now exists (`tsx --test packages/color-core/test/*.test.ts`). Fix the wording, or point the Claude-handoff import step at `npm run test:color`.
2. **The operating plan is missing.** `docs/ops/README.md` and `docs/archive/README.md` both point at "the operating plan's playbook (sections 9 to 16)" and a Now/Next/Later + RICE roadmap. No such file exists in the repo. The only roadmap present is `docs/archive/ROADMAP.md` — the CHROMA one, archived 8 November 2026.
3. **v7 does not exist.** `Kinora-code-v7.bundle` and commit `28bdd60` are absent from both machines and from the repo. Any instruction referring to them cannot be carried out.
4. **`design_guidelines.md` is still CHROMA-branded** (blue-purple `#6B7CED`), while `docs/design/` describes the current film-emulation direction. One of the two should go.

## Replying

Push a commit, open an issue, or comment on a PR in `Maleek23/kinora-app`. Do not rely on anything outside this repository — there is no shared session state, MCP server, or message bus between the two machines.
