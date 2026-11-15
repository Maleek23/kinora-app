# Agent Rules

## Before starting any task

- Run `git fetch --all --prune`, then `git pull --rebase origin main`.
- Check for new Claude branches with `git branch -r --list 'origin/claude/*'` and report any that are newer than `main`.

## After finishing a task

- Run `npm run check && npm run test:client && npm run test:server`.
- Only if they pass, commit with a clear message and run `git push origin main`.

## Claude handoff

### A) Export for Claude

```bash
git fetch origin && git checkout main && git pull
git bundle create ~/Downloads/kinora-for-claude.bundle --all
git bundle verify ~/Downloads/kinora-for-claude.bundle
```

Report the bundle file size and the `main` commit hash.

### B) Import from Claude

Triggered when the user says "import Claude's bundle".

1. Find the newest `~/Downloads/kinora-from-claude-*.bundle` and run `git bundle verify` on it.
2. Fetch its branches: `git fetch <bundle> 'refs/heads/claude/*:refs/heads/claude/*'`
3. Check out that `claude/*` branch, install, and run the full suite, reporting pass/fail:
   `npm run check`, `npm run test:client`, `npm run test:server`,
   `node --test "packages/color-core/test/*.test.ts"` (the colour-science tests — there is no `test:color` script),
   `npm run ci:lut-hashes`, and `npm run build && npm run ci:smoke`.
4. If all green: `git push -u origin claude/<branch>` and open a PR into `main`, using Claude's notes from the bundle's last commit message.
5. Never merge to `main` or force-push without explicit human approval. Never commit `.env` or secrets.

## Hard rules

- Never force-push `main`, except for a deliberate history replacement that a human has explicitly approved (back up the current `main` to `legacy-main` first).
- Never commit `.env` or secrets.
