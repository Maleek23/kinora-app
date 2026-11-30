# Run Claude Code on your own computer, next to OpenCode

Goal: Claude and OpenCode work in the **same `kinora-app` folder** on your machine.
- OpenCode stays in charge of pushing to GitHub.
- Claude uses your computer's git login.
- Nothing is linked to the Viral Ad Media account.

## 1. Use a personal Claude account

Sign in with **your own** Claude account (Pro or Max plan), not the Viral Ad Media one. That keeps Kinora fully separate.

## 2. Install Claude Code (pick one)

- **Desktop app:** download Claude for Mac or Windows from claude.ai/download, sign in, open the **Code** tab, and choose your `kinora-app` folder.
- **Terminal:**
  - Mac/Linux: `curl -fsSL https://claude.ai/install.sh | bash`
  - Windows (PowerShell): `irm https://claude.ai/install.ps1 | iex`
  - Then: `cd ~/path/to/kinora-app` and `claude`, and log in when it asks.

## 3. Share one set of rules between both tools

OpenCode reads `AGENTS.md`; Claude Code reads `CLAUDE.md`. Make `CLAUDE.md` point at `AGENTS.md` so both follow the same rules:

```bash
cd ~/path/to/kinora-app
printf '@AGENTS.md\n' > CLAUDE.md
git add CLAUDE.md && git commit -m "CLAUDE.md: share rules with AGENTS.md"
```

Then add this section to `AGENTS.md`, so the two tools never step on each other:

```markdown
## Two agents, one folder (OpenCode + Claude Code)
- Before ANY task: `git fetch origin && git status`. If on main, `git pull`.
  Never start on a dirty tree that isn't yours; ask first.
- Each task gets its own branch: `opencode/<task>` or `claude/<task>`.
- Only one agent works in the folder at a time. For parallel work, use a worktree:
  `git worktree add ../kinora-<task> -b claude/<task>`
- Before saying "done": run test:client, test:server, test:color and all ci:* checks.
- Push your branch and open a PR. Never merge to main or force-push main without
  the human's explicit OK. Never commit .env or secrets.
```

## 4. Bring Claude up to speed (first message in Claude Code)

The specs already live in `docs/design/specs/` (`STUDIO-SPEC.md`, `KEISUKE-TASKS.md`). Then paste:

```
Read AGENTS.md, README, DEPLOY.md and docs/design/specs/*.
Check out current main and confirm the tree is clean. Run npm run check,
npm run test:client, npm run test:server and npm run test:color; report the results.
The source of truth is this repository; there is no separate reference bundle or missing commit.
Then start docs/design/specs/STUDIO-SPEC.md, build step 1 (Library + upload engine)
on branch claude/studio-library, and open a PR.
```

## 5. Add the video skill (optional)

Inside Claude Code:

```
/plugin marketplace add latent-spaces/brag
/plugin install brag@brag
```

Then try `let's /brag about this --format vertical`.

## 6. iPhone builds (Mac only)

Claude Code on a Mac can run `npx cap sync ios` and open Xcode for TestFlight. That needs your Apple Developer account, which you sign in to yourself in Xcode.
