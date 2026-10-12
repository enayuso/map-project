#!/usr/bin/env bash
# Restores a scripts/backup_db.sh dump. By default into a SCRATCH database
# (belize_restore_test, created if missing) so a restore can be checked without risk; restoring
# into the live database requires naming it AND passing --force, because the dump drops and
# recreates those tables.
#
#   scripts/restore_db.sh backups/belize-app-20261012-030000.sql.gz              # scratch db
#   scripts/restore_db.sh backups/<file>.sql.gz belize --force                   # the real thing
set -euo pipefail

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

if [ "$TARGET" != "$LIVE_DB" ]; then
  docker exec "$CONTAINER" psql -U "$DB_USER" -d postgres -Atc "SELECT 1 FROM pg_database WHERE datname = '$TARGET'" | grep -q 1 \
    || docker exec "$CONTAINER" createdb -U "$DB_USER" "$TARGET"
fi

gunzip -c "$FILE" | docker exec -i "$CONTAINER" psql -U "$DB_USER" -d "$TARGET" -v ON_ERROR_STOP=1 -q
echo "Restored $FILE into database '$TARGET'."
