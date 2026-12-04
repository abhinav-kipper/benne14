# Backups: a nightly copy of the database

The free Supabase plan keeps no backups. Without a copy, a deleted, corrupted or locked project would take every order, bill, invoice number, customer number and the money book with it. Built 2026-12-05 (owner chose the nightly copy; the data is small).

## What happens every night

At 00:17 IST, after closing, `.github/workflows/backup.yml` runs `scripts/backup.sh`:

1. Copies the whole `public` schema with `pg_dump`.
2. Locks the file with the owner's passphrase (AES-256). It holds customers' phone numbers, so it never exists unlocked outside the job.
3. Saves it as a release named `copy-YYYY-MM-DD` in the private repository `benne14-backups`. This repository is public, so nothing is kept here, and the job prints no row, count, secret or database error.
4. Downloads the saved file again, unlocks it, and restores it into a throwaway Postgres where every statement must succeed; then checks it has every table, order and customer number. A copy that fails is removed and the job fails that night.
5. Removes copies older than 90 days, only after the new one is proven.

To run it by hand: GitHub → Actions → Nightly database copy → Run workflow.

When a night fails, GitHub emails whoever last changed the job's schedule, if their Actions notifications are on (GitHub → Settings → Notifications → Actions). The owner should open Actions now and then and look for a green tick; a phone alert is not built. GitHub also pauses scheduled jobs after 60 days with no commit to the repository.

## Setting it up (once)

1. The private repository `benne14-backups`, in the same GitHub account as this one, with a README (a release cannot be made in an empty repository).
2. The three secrets (GitHub → benne14 → Settings → Secrets and variables → Actions):

| Secret | What it is |
| --- | --- |
| `BACKUP_DB_URL` | Supabase → Connect → **Session pooler** connection string, with the database password in place of `[YOUR-PASSWORD]`. Not "Direct connection": GitHub cannot reach it. A password with anything but letters and digits must be percent-encoded (`@` is `%40`, `/` is `%2F`, `%` is `%25`); simplest is to reset it to letters and digits only. |
| `BACKUP_PASSPHRASE` | The owner's passphrase. Kept on paper by the owner. Without it no copy can be opened, by anyone. |
| `BACKUP_REPO_TOKEN` | A fine-grained GitHub token for `benne14-backups` only, Contents: read and write. It expires: renew it before the date GitHub shows, or the nightly job starts failing. |

Never in the chat, never in a file.

3. Run it once by hand and see it go green.
4. **Prove the paper passphrase**: download that first file from `benne14-backups` → Releases and open it with the passphrase as written on paper (`gpg -d <file> | gunzip | head`). The job only proves the secret typed into GitHub; a typo there would give months of copies nobody can open. Do this again whenever the secret is changed.

## The bad day: getting the shop back

1. Download the newest file from `benne14-backups` → Releases.
2. Unlock it: `gpg -d benne14-YYYY-MM-DD.sql.gz.gpg | gunzip > db.sql` and type the passphrase.
3. Create a new Supabase project and load the file into it as it is: `psql "<the new project's connection string>" < db.sql`. Do not drop or recreate the `public` schema first: that removes the permissions the app's key needs, and they do not come back. One "schema public already exists" line is harmless (so is "invalid command \restrict" from an old `psql`).
4. **Not optional:** run every file in `supabase/migrations/` in order (each is safe to run twice). The copy carries no permissions, so until this is done the customers' numbers and the order function are open to anyone holding the site's public key.
5. In Vercel set `NEXT_PUBLIC_SUPABASE_URL` and `SUPABASE_SECRET_KEY` to the new project's, and redeploy.
6. `GET /api/health` shows `database: ok`. At most one day of orders is missing; that day's payments are in Easebuzz's records.
7. Dish photos the owner uploaded point at the old project and show broken: upload them again in the owner app → Menu.

Ask Claude to do steps 2 to 6 with you; only the passphrase and keys are yours to type.

## What it does not cover

- More than a day: a failure mid-shift loses that day's orders (the money is safe at Easebuzz).
- Dish photos (Supabase Storage). A copy job for them is not built.
- A phone alert when the last good copy is old.

## Free plan limits to know

- The project pauses after a week without use. The uptime check calls it every 15 minutes, so it stays awake.
- 500 MB of database: owner app → System → Technical detail shows the size.
