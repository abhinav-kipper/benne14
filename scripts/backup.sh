#!/usr/bin/env bash
# The nightly copy of the shop's database (docs/backups.md). Run by .github/workflows/backup.yml.
# Needs: BACKUP_DB_URL (Supabase's "Session pooler" connection string), BACKUP_PASSPHRASE,
# GH_TOKEN (may write releases in BACKUP_REPO) and BACKUP_REPO (owner/name, private).
# This repository is public and so are its job logs: nothing here prints a row, a count or a secret.
set -euo pipefail
: "${BACKUP_DB_URL:?not set}" "${BACKUP_PASSPHRASE:?not set}" "${GH_TOKEN:?not set}" "${BACKUP_REPO:?not set}"
KEEP_DAYS="${KEEP_DAYS:-90}"
PG=postgres:17 # pg_dump must be at least as new as the server
DAY="$(TZ=Asia/Kolkata date +%F)"
WORK="$(mktemp -d)"
trap 'rm -rf "$WORK"; docker rm -f benne-restore >/dev/null 2>&1 || true' EXIT

live() { docker run --rm -i -e PGURL="$BACKUP_DB_URL" "$PG" sh -c 'psql "$PGURL" -At -v ON_ERROR_STOP=1 -c "$1"' sh "$1"; }
copy() { docker exec -i benne-restore psql -U postgres -At -c "$1"; }
# what must be the same in the copy: how many tables, and how many orders placed before the copy began
TABLES="select count(*) from information_schema.tables where table_schema = 'public' and table_type = 'BASE TABLE'"
STARTED="$(date -u +%FT%TZ)"
ORDERS="select count(*) from public.orders where created_at < '$STARTED'"

echo "1/4 copying the database"
docker run --rm -e PGURL="$BACKUP_DB_URL" "$PG" sh -c 'pg_dump "$PGURL" --schema=public --no-owner --no-privileges' >"$WORK/db.sql"
test "$(wc -c <"$WORK/db.sql")" -gt 10000 || { echo "the copy is empty"; exit 1; }

echo "2/4 locking it with the passphrase"
FILE="benne14-$DAY.sql.gz.gpg"
gzip -9 <"$WORK/db.sql" | gpg --batch --yes --pinentry-mode loopback --passphrase "$BACKUP_PASSPHRASE" \
  --symmetric --cipher-algo AES256 -o "$WORK/$FILE"

echo "3/4 saving it"
TAG="copy-$DAY"
gh release delete "$TAG" --repo "$BACKUP_REPO" --yes --cleanup-tag >/dev/null 2>&1 || true # a second run the same day replaces the first
gh release create "$TAG" "$WORK/$FILE" --repo "$BACKUP_REPO" --title "$DAY" --notes "Nightly copy of the Benne 14 database. Locked: see docs/backups.md in the app's repository." >/dev/null
# copies older than KEEP_DAYS go
CUT="$(date -u -d "-$KEEP_DAYS days" +%F)"
gh release list --repo "$BACKUP_REPO" --limit 500 --json tagName --jq '.[].tagName' | while read -r t; do
  case "$t" in copy-????-??-??) ;; *) continue ;; esac
  if [[ "${t#copy-}" < "$CUT" ]]; then gh release delete "$t" --repo "$BACKUP_REPO" --yes --cleanup-tag >/dev/null; fi
done

echo "4/4 proving the saved copy opens and restores"
gh release download "$TAG" --repo "$BACKUP_REPO" --pattern "$FILE" --dir "$WORK/back" >/dev/null
gpg --batch --quiet --pinentry-mode loopback --passphrase "$BACKUP_PASSPHRASE" -d "$WORK/back/$FILE" | gunzip >"$WORK/back.sql"
docker run -d --name benne-restore -e POSTGRES_PASSWORD=restore "$PG" >/dev/null
for _ in $(seq 1 30); do docker exec benne-restore pg_isready -U postgres >/dev/null 2>&1 && break; sleep 1; done
sleep 2
docker exec -i benne-restore psql -U postgres -q >/dev/null 2>"$WORK/restore.err" <"$WORK/back.sql" || true
if [ "$(live "$TABLES")" != "$(copy "$TABLES")" ]; then echo "the restored copy is missing tables"; exit 1; fi
if [ "$(live "$ORDERS")" != "$(copy "$ORDERS")" ]; then echo "the restored copy does not have every order"; exit 1; fi
echo "done: the copy for $DAY is saved, opens with the passphrase and restores with every table and order"
