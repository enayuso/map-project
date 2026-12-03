#!/usr/bin/env bash
# Backs up the app's own data from the shared `belize` Postgres — profiles, lists,
# hazard reports, place corrections, config, client errors, etc. — NOT the OSM/import tables
# (planet_osm_*, water_polygons: large and rebuilt from the OSM extract with the documented
# scripts). Writes backups/belize-app-<timestamp>.sql.gz and keeps the newest $KEEP (default 14).
#
#   scripts/backup_db.sh                       # one backup now
#   0 3 * * *  /path/to/repo/scripts/backup_db.sh >> /var/log/belize-backup.log 2>&1   # nightly, cron
#
# Restore with scripts/restore_db.sh (into a scratch database first — see its header).
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
CONTAINER="${PG_CONTAINER:-belize-postgis}"
DB_USER="${DB_USER:-belize}"
DB_NAME="${DB_NAME:-belize}"
BACKUP_DIR="${BACKUP_DIR:-$ROOT_DIR/backups}"
KEEP="${KEEP:-14}"
umask 077
mkdir -p "$BACKUP_DIR"

# Every public table except the rebuildable OSM/geo ones.
tables=$(docker exec "$CONTAINER" psql -U "$DB_USER" -d "$DB_NAME" -Atc "
  SELECT tablename FROM pg_tables
  WHERE schemaname = 'public'
    AND tablename NOT LIKE 'planet_osm%'
    AND tablename NOT IN ('water_polygons', 'spatial_ref_sys', 'osm2pgsql_properties')
  ORDER BY tablename")
if [ -z "$tables" ]; then echo "no app tables found" >&2; exit 1; fi

args=()
for t in $tables; do args+=(-t "public.$t"); done

out="$BACKUP_DIR/belize-app-$(date +%Y%m%d-%H%M%S).sql.gz"
tmp=$(mktemp "$BACKUP_DIR/.belize-app.XXXXXX")
trap 'rm -f "$tmp"' EXIT
# Keep tables for ephemeral credentials and shares, without backing up their rows.
docker exec "$CONTAINER" pg_dump -U "$DB_USER" -d "$DB_NAME" --no-owner --clean --if-exists \
  --exclude-table-data=public.location_shares \
  --exclude-table-data=public.profile_sessions \
  --exclude-table-data=public.email_verification_codes \
  --exclude-table-data=public.password_reset_codes "${args[@]}" | gzip > "$tmp"
gzip -t "$tmp"
if ! gzip -cd "$tmp" | tail -n 12 | grep -Fx -- '-- PostgreSQL database dump complete' >/dev/null; then
  echo "backup failed (incomplete dump)" >&2
  exit 1
fi
mv "$tmp" "$out"

size=$(wc -c < "$out")
echo "Backed up $(echo "$tables" | wc -w | tr -d ' ') tables -> $out ($size bytes)"

# Rotation: delete all but the newest $KEEP.
ls -1t "$BACKUP_DIR"/belize-app-*.sql.gz 2>/dev/null | tail -n +"$((KEEP + 1))" | while read -r old; do rm -f "$old"; echo "removed old backup $old"; done
