# Postgres backup and restore

What's in the database: accounts (email, hashed password, plan, Stripe IDs), saved LUT presets, password-reset tokens, sessions, anonymous event counts and the iPhone waitlist. No photos.

Policy (operating plan, section 14): daily backups with at least 7 days' retention, a monthly export to the founder's own storage, and a restore test every quarter.

## Backups Render makes

Paid Render Postgres instances are backed up automatically, with point-in-time recovery for a window that depends on your workspace plan. Check what yours includes at Render → `kinora-db` → **Recovery**. Free databases have no backups; don't use one in production.

## Export now (before risky changes, and monthly)

Render → `kinora-db` → **Recovery** (or Backups) → **Create export**, then download it. Or with `pg_dump` from your laptop:

1. Render → `kinora-db` → **Networking**: add your IP to the allow list for the duration (the Blueprint keeps the database private by default).
2. Copy the **External Database URL** (Connect menu).
3. Run (Postgres 16 client tools):

   ```bash
   pg_dump --format=custom --no-owner --no-privileges \
     --file "kinora-$(date -u +%Y%m%d-%H%M).dump" "$EXTERNAL_DATABASE_URL"
   ```

4. Remove your IP from the allow list.
5. Store the file in the founder's encrypted storage (it contains emails and password hashes). Keep 12 monthly copies.

## Restore

**Safest: restore into a new database, check it, then switch.**

1. Render → `kinora-db` → **Recovery** → choose a time → restore to a **new** database. Or create an empty Postgres and load a dump:

   ```bash
   pg_restore --no-owner --no-privileges --clean --if-exists \
     --dbname "$NEW_DATABASE_URL" kinora-YYYYMMDD-HHMM.dump
   ```

2. Check it: `psql "$NEW_DATABASE_URL" -c "select count(*) from users; select tier, count(*) from users group by 1;"`. Compare with what you expect.
3. Point the app at it: Render → `kinora` → Environment → `DATABASE_URL` = the new database's **Internal** URL → Save (redeploys). If the Blueprint manages `DATABASE_URL`, also change `fromDatabase.name` in `render.yaml` in a PR so the next Blueprint sync doesn't switch it back.
4. Run the smoke test (`docs/DEPLOY.md` section 5) and sign in with a known account.
5. Keep the old database for a week, then delete it.

Sessions live in the database, so a restore to an earlier time may sign some people out. That's expected.

## Quarterly restore drill (30 minutes)

1. Take an export (above).
2. Restore it into a scratch database (a local Postgres 16, or a temporary Render database).
3. Run the counts in step 2 of Restore and compare with production.
4. Optionally start the app against it locally: `DATABASE_URL=<scratch> SESSION_SECRET=drill npm start`, sign in with a test account.
5. Delete the scratch database. Write the date and result in the monthly business review.

## Without Postgres

If `DATABASE_URL` is unset, accounts live in `data/storage.json` and counts in `data/growth.json` (or `DATA_DIR`). Back up that folder; restore by putting it back while the server is stopped.
