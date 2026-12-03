#!/usr/bin/env bash
# Restores a scripts/backup_db.sh dump. By default into a SCRATCH database
# (belize_restore_test, created if missing) so a restore can be checked without risk; restoring
# into the live database requires naming it AND passing --force, because the dump drops and
# recreates those tables.
#
#   scripts/restore_db.sh backups/belize-app-20261012-030000.sql.gz              # scratch db
#   scripts/restore_db.sh backups/<file>.sql.gz belize --force                   # the real thing
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"

FILE="${1:?usage: restore_db.sh <backup.sql.gz> [target_db] [--force]}"
TARGET="${2:-belize_restore_test}"
FORCE="${3:-}"
CONTAINER="${PG_CONTAINER:-belize-postgis}"
DB_USER="${DB_USER:-belize}"
LIVE_DB="${DB_NAME:-belize}"

if [ "$TARGET" = "$LIVE_DB" ] && [ "$FORCE" != "--force" ]; then
  echo "Refusing to overwrite the live database '$LIVE_DB' without --force." >&2
  exit 2
fi

if [[ ! $TARGET =~ ^[A-Za-z_][A-Za-z0-9_]{0,62}$ ]]; then
  echo "Invalid target database name." >&2
  exit 2
fi
umask 077
sql=$(mktemp)
trap 'rm -f "$sql"' EXIT
gzip -cd "$FILE" > "$sql"
if ! tail -n 12 "$sql" | grep -Fx -- '-- PostgreSQL database dump complete' >/dev/null; then
  echo "Refusing to restore an incomplete dump." >&2
  exit 2
fi

# Older backups included share rows. An active code could have been revoked
# after the snapshot, so clear rows imported from those archives.
restores_share_rows=false
if grep -Eq '^COPY public\.location_shares \(.*\) FROM stdin;$' "$sql"; then
  restores_share_rows=true
fi

if [ "$TARGET" != "$LIVE_DB" ]; then
  docker exec "$CONTAINER" psql -U "$DB_USER" -d postgres -Atc "SELECT 1 FROM pg_database WHERE datname = '$TARGET'" | grep -q 1 \
    || docker exec "$CONTAINER" createdb -U "$DB_USER" "$TARGET"
fi

{
  # Legacy dumps drop profiles before restoring them. Remove the newer
  # ephemeral tables first when the dump contains a profile schema.
  if grep -Eq '^CREATE TABLE public\.profiles \(' "$sql"; then
    printf '%s\n' 'DROP TABLE IF EXISTS public.password_reset_codes, public.email_verification_codes, public.profile_sessions;'
  fi
  cat "$sql"
  printf '\n%s\n' 'SET LOCAL search_path = public, pg_catalog;'
  printf '%s\n' 'ALTER TABLE IF EXISTS public.location_shares ADD COLUMN IF NOT EXISTS owner_token_hash TEXT;'
  if [[ "$restores_share_rows" == true ]]; then
    printf '%s\n' 'DELETE FROM public.location_shares;'
  fi
  cat "$ROOT_DIR/scripts/profile_schema.sql"
  printf '\n%s\n' 'TRUNCATE public.profile_sessions, public.email_verification_codes, public.password_reset_codes;'
} | docker exec -i "$CONTAINER" psql -U "$DB_USER" -d "$TARGET" --single-transaction -v ON_ERROR_STOP=1 -q -f -
echo "Restored $FILE into database '$TARGET'."
