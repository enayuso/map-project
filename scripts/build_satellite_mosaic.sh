#!/usr/bin/env bash
# Build the Sentinel-2 L2A true-colour archive served by Martin. Requires
# GDAL 3.8+ (WebP MBTiles), its Python bindings and NumPy. Sentinel data is available
# through the public Earth Search catalogue and the AWS sentinel-cogs bucket.
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
OUTPUT="${1:-$ROOT_DIR/data/satellite/belize_satellite.mbtiles}"
DATE_RANGE="${SATELLITE_DATE_RANGE:-2025-01-01T00:00:00Z/2026-12-01T23:59:59Z}"

# Match the detailed water and mobile camera coverage.
MINLON=-89.35; MINLAT=15.75; MAXLON=-86.75; MAXLAT=18.60
mkdir -p "$(dirname "$OUTPUT")"
SCRATCH_DIR="$(mktemp -d "$(dirname "$OUTPUT")/.satellite-build.XXXXXX")"
trap 'rm -rf "$SCRATCH_DIR"' EXIT

python3 "$ROOT_DIR/scripts/select_satellite_scenes.py" \
  "$MINLON" "$MINLAT" "$MAXLON" "$MAXLAT" "$DATE_RANGE" --max-cloud 20 \
  > "$SCRATCH_DIR/scenes.txt"
# Stream overlapping COG windows. Keep actual scene coverage in the alpha
# band through feathering, WebP encoding and overview creation.
export GDAL_DISABLE_READDIR_ON_OPEN=EMPTY_DIR
export GDAL_HTTP_MAX_RETRY=4
export GDAL_HTTP_RETRY_DELAY=2
export GDAL_CACHEMAX="${GDAL_CACHEMAX:-96}"
python3 "$ROOT_DIR/scripts/blend_satellite_scenes.py" \
  "$SCRATCH_DIR/scenes.txt" "$SCRATCH_DIR/mosaic.tif" "$MINLON" "$MINLAT" "$MAXLON" "$MAXLAT"

archive="$SCRATCH_DIR/belize.mbtiles"
gdal_translate -of MBTILES -co TILE_FORMAT=WEBP -co QUALITY=75 \
  "$SCRATCH_DIR/mosaic.tif" "$archive"
gdaladdo -r average "$archive" 2 4 8 16 32

python3 - "$archive" <<'PY'
import sqlite3
import sys

with sqlite3.connect(sys.argv[1]) as db:
    zooms = {row[0] for row in db.execute("SELECT DISTINCT zoom_level FROM tiles")}
    if zooms != set(range(9, 15)):
        raise SystemExit(f"Expected imagery zooms 9–14. Found {sorted(zooms)}.")
PY

mv "$archive" "$OUTPUT"
printf 'Built %s. Restart the Martin instance that serves it to load the archive.\n' "$OUTPUT"
