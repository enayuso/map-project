#!/usr/bin/env bash
# Load a prepared map snapshot into a separate candidate stack.
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
export MAP_RELEASE_ID="${1:?pass the prepared snapshot ID, e.g. 2026-12-01}"
[[ "$MAP_RELEASE_ID" =~ ^[a-z0-9][a-z0-9-]{0,39}$ ]] || exit 2
export MAP_RELEASE_DIR="$ROOT/data/releases/$MAP_RELEASE_ID"
[[ -f "$MAP_RELEASE_DIR/manifest.json" ]] || { echo "Missing a prepared manifest." >&2; exit 2; }
[[ -n "${TILE_DB_PASSWORD:-}" ]] || { echo "Set TILE_DB_PASSWORD for this candidate." >&2; exit 2; }
PYTHON_BIN="${PYTHON_BIN:-python3}"
password_encoded="$("$PYTHON_BIN" -c 'from urllib.parse import quote; import os; print(quote(os.environ["TILE_DB_PASSWORD"], safe=""))')"
export TILE_DATABASE_URL="postgres://belize:$password_encoded@postgis:5432/belize"
unset password_encoded

compose=(docker compose -p "belize-map-$MAP_RELEASE_ID" -f "$ROOT/deploy/map-release.compose.yml")
if ! docker network inspect belizemap_data_edge >/dev/null 2>&1; then
  docker network create belizemap_data_edge >/dev/null
fi
"$PYTHON_BIN" "$ROOT/scripts/verify_map_release.py" --manifest "$MAP_RELEASE_DIR" --inputs-only
if [[ -f "$MAP_RELEASE_DIR/indexed.env" ]]; then
  echo "This candidate already has a search collection. Use its existing services or start a new snapshot." >&2
  exit 2
fi
tiles="$MAP_RELEASE_DIR/tiles"
if [[ ! -d "$tiles" ]]; then
  stage="$(mktemp -d "$MAP_RELEASE_DIR/.tiles.XXXXXX")"
  trap 'rm -rf "$stage"' EXIT
  # The image reads these assets as its own user.
  chmod 755 "$stage"
  mkdir -p "$stage"/{satellite,fonts}
  cp "$ROOT/backend/martin-config.yaml" "$ROOT/backend/build_display_lines.sql" "$stage/"
  cp "$ROOT/data/raw/belize_water.geojson" "$stage/water.geojson"
  cp "$ROOT/data/satellite/belize_satellite.mbtiles" "$stage/satellite/"
  cp "$ROOT/data/fonts/NotoSans-Regular.ttf" "$ROOT/data/fonts/NotoSans-Bold.ttf" "$stage/fonts/"
  "$PYTHON_BIN" "$ROOT/scripts/overview_belize_border.py" > "$stage/overview-boundary.json"
  "$PYTHON_BIN" "$ROOT/scripts/render_styles.py" "${BELIZEMAP_API_ORIGIN:?set the edge origin for clients}" \
    --output-dir "$stage/styles"
  PYTHONPATH="$ROOT/scripts${PYTHONPATH:+:$PYTHONPATH}" "$PYTHON_BIN" -c \
    'from pathlib import Path; import sys; from verify_map_release import tile_inputs; tile_inputs(Path(sys.argv[1]), write=True)' "$stage"
  "$PYTHON_BIN" -c 'import os, sys; os.rename(*sys.argv[1:])' "$stage" "$tiles"
fi
PYTHONPATH="$ROOT/scripts${PYTHONPATH:+:$PYTHONPATH}" "$PYTHON_BIN" -c \
  'from pathlib import Path; import sys; from verify_map_release import tile_inputs; tile_inputs(Path(sys.argv[1]))' "$tiles"
"${compose[@]}" up -d --wait postgis
"${compose[@]}" run --rm importer sh -eu -c '
  psql -v ON_ERROR_STOP=1 -c "CREATE EXTENSION IF NOT EXISTS hstore; CREATE EXTENSION IF NOT EXISTS postgis;"
  osm2pgsql --slim --hstore --create /source/belize-latest.osm.pbf
  ogr2ogr -f PostgreSQL PG: /source/tiles/water.geojson -nln water_polygons -nlt PROMOTE_TO_MULTI \
    -lco GEOMETRY_NAME=way -lco FID=osm_id -overwrite
'
overview_boundary="$(cat "$tiles/overview-boundary.json")"
"${compose[@]}" exec -T postgis psql -U belize -d belize \
  -v "overview_boundary=$overview_boundary" < "$tiles/build_display_lines.sql"
"${compose[@]}" up -d martin nominatim valhalla
collection="pois_${MAP_RELEASE_ID//-/_}_$(date -u +%Y%m%d%H%M%S)"
osm_version="$("$PYTHON_BIN" -c 'import json,sys; print(json.load(open(sys.argv[1]))["osm"]["timestamp"])' "$MAP_RELEASE_DIR/manifest.json")"
overture_version="$("$PYTHON_BIN" -c 'import json,sys; print(json.load(open(sys.argv[1]))["overture"]["release"])' "$MAP_RELEASE_DIR/manifest.json")"
POSTGIS_CONTAINER="$("${compose[@]}" ps -q postgis)" \
  NOMINATIM_LOOKUP_URL="http://127.0.0.1:${MAP_GEOCODER_PORT:-8382}" \
  POI_STAGE_ONLY=1 PYTHON_BIN="$PYTHON_BIN" OVERTURE_PLACES_PATH="$MAP_RELEASE_DIR/places.geojson" \
  OVERTURE_SOURCE_VERSION="$overture_version" BELIZE_BOUNDARY_PATH="$MAP_RELEASE_DIR/belize-boundary.geojson" \
  "$ROOT/scripts/reindex_pois.sh" "$collection" "$osm_version"
printf '%s\n' "$collection" > "$MAP_RELEASE_DIR/indexed.env"
echo "Staged $collection. Run the release verifier before promotion."
