# Backups without the paid Supabase plan (plan, not built; owner asked 2026-12-04)

The free Supabase plan keeps no backups. If the project is deleted, corrupted or locked, every order, bill, invoice number, customer number and the money book are gone. This is the plan to make that survivable for ₹0.

## What we would build

1. **A nightly copy, kept outside Supabase.** A GitHub Actions job at 3 am IST runs `pg_dump` on the whole database, encrypts the file with a passphrase only the owner holds, and keeps it as a private artifact of this repository (90 days of nightly copies). The dump has customers' phone numbers, so it is never stored unencrypted.
2. **A restore drill, every week, by itself.** A second job takes the latest copy, restores it into a throwaway Postgres inside GitHub, and checks it: the tables are there, yesterday's order count and takings match what the live site reports. A backup that cannot be restored is found that week, not on the bad day.
3. **A second place.** Once a month the newest encrypted copy also goes to the owner's Google Drive (or the owner downloads it from the owner app → System). Two places, two companies.
4. **An alert when it stops.** The System page and the owner's phone say so when the last good backup is older than two days.
5. **A one-page "bad day" guide**: new Supabase project → restore the file → change two settings in Vercel → the shop is back, with at most one day's orders lost (the bills of that day are still in Easebuzz's records).

## What it needs from the owner

- The database's connection string (Supabase → Project settings → Database) and a passphrase, both typed into GitHub's secrets, never the chat.
- To keep the passphrase somewhere safe: without it the copies cannot be opened.

## What it does not give

- Point-in-time recovery: a bad day loses up to 24 hours of orders (the paid plan's daily backups lose the same; only its add-on does better). A copy every 6 hours is possible if a day is too much.
- Protection of dish photos (they are in Supabase Storage): the plan copies them weekly as a second step.

## Free plan limits to know

- The project pauses after a week without use. The uptime check already calls it every 15 minutes, so it stays awake.
- 500 MB of database: owner app → System → Technical detail shows the size.
