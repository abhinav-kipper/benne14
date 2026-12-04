# Backups: a nightly copy of the database

The free Supabase plan keeps no backups. Without a copy, a deleted, corrupted or locked project would take every order, bill, invoice number, customer number and the money book with it. Built 2026-12-05 (owner chose the nightly copy; the data is small).

## What happens every night

At 00:17 IST, after closing, `.github/workflows/backup.yml` runs `scripts/backup.sh`:

1. Copies the whole `public` schema with `pg_dump`.
2. Locks the file with the owner's passphrase (AES-256). It holds customers' phone numbers, so it never exists unlocked outside the job.
3. Saves it as a release named `copy-YYYY-MM-DD` in the private repository `benne14-backups`. This repository is public, so nothing is kept here, and the job prints no row, count or secret.
4. Downloads the saved file again, unlocks it, restores it into a throwaway Postgres and checks it has every table and every order. A copy that cannot be restored fails the job that night.
5. Removes copies older than 90 days.

If the job fails, GitHub emails the owner. To run it by hand: GitHub → Actions → Nightly database copy → Run workflow.

## What it needs (GitHub → benne14 → Settings → Secrets and variables → Actions)

| Secret | What it is |
| --- | --- |
| `BACKUP_DB_URL` | Supabase → Connect → **Session pooler** connection string, with the database password in it. Not "Direct connection": GitHub cannot reach it. |
| `BACKUP_PASSPHRASE` | The owner's passphrase. Kept on paper by the owner. Without it no copy can be opened, by anyone. |
| `BACKUP_REPO_TOKEN` | A fine-grained GitHub token for `benne14-backups` only, Contents: read and write. It expires: renew it before the date GitHub shows, or the nightly job starts failing. |

Never in the chat, never in a file.

## The bad day: getting the shop back

1. Download the newest file from `benne14-backups` → Releases.
2. Unlock it: `gpg -d benne14-YYYY-MM-DD.sql.gz.gpg | gunzip > db.sql` and type the passphrase.
3. Create a new Supabase project. In its SQL editor run `drop schema public cascade; create schema public;`, then load the file: `psql "<the new project's connection string>" < db.sql`. One "schema public already exists" line is harmless.
4. Run again the `revoke` and `enable row level security` lines: simplest is to run every file in `supabase/migrations/` in order (each is safe to run twice). The copy carries no grants, on purpose.
5. In Vercel set `NEXT_PUBLIC_SUPABASE_URL` and `SUPABASE_SECRET_KEY` to the new project's, and redeploy.
6. `GET /api/health` shows `database: ok`. At most one day of orders is missing; that day's payments are in Easebuzz's records.

Ask Claude to do steps 2 to 6 with you; only the passphrase and keys are yours to type.

## What it does not cover

- More than a day: a failure mid-shift loses that day's orders (the money is safe at Easebuzz).
- Dish photos (Supabase Storage). They are also on the owner's phone; a copy job for them is not built.
- A phone alert when the last good copy is old. GitHub's email on a failed night is the only signal for now.

## Free plan limits to know

- The project pauses after a week without use. The uptime check calls it every 15 minutes, so it stays awake.
- 500 MB of database: owner app → System → Technical detail shows the size.
