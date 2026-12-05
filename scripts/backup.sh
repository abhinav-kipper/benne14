#!/usr/bin/env bash
# The nightly copy of the shop's database (docs/backups.md). Run by .github/workflows/backup.yml.
# Needs: PGHOST, PGPORT, PGUSER, PGDATABASE (Supabase's "Session pooler", not secret) and PGPASSWORD
# (the database password, as typed: no encoding needed), BACKUP_PASSPHRASE,
# GH_TOKEN (may write releases in BACKUP_REPO) and BACKUP_REPO (owner/name, private).
# This repository is public and so are its job logs: nothing here prints a row, a count, a secret or
# a database tool's own error.
set -euo pipefail
: "${PGHOST:?not set}" "${PGUSER:?not set}" "${PGPASSWORD:?not set}" "${BACKUP_PASSPHRASE:?not set}" "${GH_TOKEN:?not set}" "${BACKUP_REPO:?not set}"
KEEP_DAYS="${KEEP_DAYS:-90}"
PG=postgres:17 # pg_dump must be at least as new as the server
DAY="$(TZ=Asia/Kolkata date +%F)"
TAG="copy-$DAY"
FILE="benne14-$DAY.sql.gz.gpg"
WORK="$(mktemp -d)"
SAVED=
PROVEN=
finish() {
  # a copy that was saved but not proven must not sit there as the newest one
  if [ -n "$SAVED" ] && [ -z "$PROVEN" ]; then
    gh release delete "$TAG" --repo "$BACKUP_REPO" --yes --cleanup-tag >/dev/null 2>&1 </dev/null || true
  fi
  rm -rf "$WORK"
  docker rm -f benne-restore >/dev/null 2>&1 || true
}
trap finish EXIT
export PGHOST PGUSER PGPASSWORD PGPORT="${PGPORT:-5432}" PGDATABASE="${PGDATABASE:-postgres}" PGSSLMODE=require
DB=(-e PGHOST -e PGPORT -e PGUSER -e PGPASSWORD -e PGDATABASE -e PGSSLMODE)
CANNOT="could not reach the database: check the secret BACKUP_DB_PASSWORD, and the pooler host and user in .github/workflows/backup.yml"

# one number from the live database / from the restored copy; anything else stops the job
live() {
  local n
  n="$(docker run --rm "${DB[@]}" "$PG" psql -At -v ON_ERROR_STOP=1 -c "$1" 2>/dev/null)" || { echo "$CANNOT"; exit 1; }
  [[ "$n" =~ ^[0-9]+$ ]] || { echo "the live database gave no count"; exit 1; }
  echo "$n"
}
copy() {
  local n
  n="$(docker exec -i benne-restore psql -h 127.0.0.1 -U postgres -At -v ON_ERROR_STOP=1 -c "$1" 2>/dev/null)" || { echo "the restored copy could not be read"; exit 1; }
  [[ "$n" =~ ^[0-9]+$ ]] || { echo "the restored copy gave no count"; exit 1; }
  echo "$n"
}
same() { # $1 what, $2 query
  local a b
  a="$(live "$2")" || { echo "$a"; exit 1; }
  b="$(copy "$2")" || { echo "$b"; exit 1; }
  [ "$a" = "$b" ] || { echo "the restored copy does not have every $1"; exit 1; }
}
STARTED="$(date -u +%FT%TZ)"

echo "1/4 copying the database"
docker pull -q "$PG" >/dev/null
docker run --rm "${DB[@]}" "$PG" pg_dump --schema=public --no-owner --no-privileges >"$WORK/db.sql" 2>/dev/null || { echo "$CANNOT"; exit 1; }
test "$(wc -c <"$WORK/db.sql")" -gt 10000 || { echo "the copy is empty"; exit 1; }

echo "2/4 locking it with the passphrase"
gzip -9 <"$WORK/db.sql" | gpg --batch --yes --pinentry-mode loopback --passphrase-fd 3 \
  --symmetric --cipher-algo AES256 -o "$WORK/$FILE" 3<<<"$BACKUP_PASSPHRASE"
rm "$WORK/db.sql"

echo "3/4 saving it"
gh release delete "$TAG" --repo "$BACKUP_REPO" --yes --cleanup-tag >/dev/null 2>&1 </dev/null || true # a second run the same day replaces the first
gh release create "$TAG" "$WORK/$FILE" --repo "$BACKUP_REPO" --title "$DAY" \
  --notes "Nightly copy of the Benne 14 database. Locked: see docs/backups.md in the app's repository." >/dev/null
SAVED=1

echo "4/4 proving the saved copy opens and restores"
gh release download "$TAG" --repo "$BACKUP_REPO" --pattern "$FILE" --dir "$WORK/back" >/dev/null
gpg --batch --quiet --pinentry-mode loopback --passphrase-fd 3 -d "$WORK/back/$FILE" 3<<<"$BACKUP_PASSPHRASE" | gunzip >"$WORK/back.sql"
docker run -d --name benne-restore -e POSTGRES_PASSWORD=restore "$PG" >/dev/null
for _ in $(seq 1 60); do
  docker exec benne-restore pg_isready -h 127.0.0.1 -U postgres >/dev/null 2>&1 && break
  sleep 1
done
# the copy makes the public schema itself, so the throwaway database's own one goes first
if grep -q '^CREATE SCHEMA public' "$WORK/back.sql"; then
  docker exec -i benne-restore psql -h 127.0.0.1 -U postgres -q -c 'drop schema public cascade' >/dev/null 2>&1
fi
# every statement must succeed; its errors would quote rows, so they are not printed
docker exec -i benne-restore psql -h 127.0.0.1 -U postgres -q -v ON_ERROR_STOP=1 --single-transaction \
  >/dev/null 2>"$WORK/restore.err" <"$WORK/back.sql" || { echo "the saved copy did not restore cleanly"; exit 1; }
same table "select count(*) from information_schema.tables where table_schema = 'public' and table_type = 'BASE TABLE'"
same order "select count(*) from public.orders where created_at < '$STARTED'"
same customer "select count(distinct customer_phone) from public.orders where created_at < '$STARTED'"
PROVEN=1

# only now, with a proven copy saved, do copies older than KEEP_DAYS go
CUT="$(TZ=Asia/Kolkata date -d "-$KEEP_DAYS days" +%F)"
gh release list --repo "$BACKUP_REPO" --limit 500 --json tagName --jq '.[].tagName' | while read -r t; do
  case "$t" in copy-????-??-??) ;; *) continue ;; esac
  if [[ "${t#copy-}" < "$CUT" ]]; then gh release delete "$t" --repo "$BACKUP_REPO" --yes --cleanup-tag >/dev/null </dev/null; fi
done
echo "done: the copy for $DAY is saved, opens with the passphrase and restores without an error"
