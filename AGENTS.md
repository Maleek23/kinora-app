# Agent Rules

## Before starting any task

- Run `git fetch --all --prune`, then `git pull --rebase origin main`.
- Check for new Claude branches with `git branch -r --list 'origin/claude/*'` and report any that are newer than `main`.

## After finishing a task

- Run `npm run check && npm run test:client && npm run test:server`.
- Only if they pass, commit with a clear message and run `git push origin main`.

## Hard rules

- Never force-push `main`, except for a deliberate history replacement that a human has explicitly approved (back up the current `main` to `legacy-main` first).
- Never commit `.env` or secrets.
