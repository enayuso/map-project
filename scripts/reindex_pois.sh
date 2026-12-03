#!/usr/bin/env bash
# Stage and validate a new POI collection before changing the live alias.
# Set POI_STAGE_ONLY=1 to leave a candidate available for a wider data release.
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
COLLECTION="${1:?usage: scripts/reindex_pois.sh pois_VERSION OSM_SOURCE_VERSION}"
SOURCE_VERSION="${2:?provide the OSM extract timestamp or release ID}"
CSV_PATH="$(mktemp -t belizemap-pois.XXXXXX)"
trap 'rm -f "$CSV_PATH"' EXIT
PYTHON_BIN="${PYTHON_BIN:-python3}"

echo "==> Exporting named POI points from PostGIS..."
"$ROOT_DIR/scripts/db_exec.sh" psql -A -F',' -c "
COPY (
  WITH named_areas AS (
    SELECT DISTINCT ON (area.osm_id) 'area-' || area.osm_id AS id, area.name, area.amenity, area.shop, area.tourism,
           area.leisure, area.aeroway,
           area.tags, ST_PointOnSurface(area.way) AS way
    FROM planet_osm_polygon AS area
    WHERE (area.amenity IS NOT NULL OR area.shop IS NOT NULL OR area.tourism IS NOT NULL
           OR area.leisure IN ('fitness_centre', 'park')
           OR (area.aeroway IN ('aerodrome', 'terminal')
               AND COALESCE(area.tags->'access', '') NOT IN ('no', 'private', 'military')))
      AND area.name IS NOT NULL AND area.name <> ''
      AND NOT EXISTS (
        SELECT 1 FROM planet_osm_point AS point
        WHERE lower(point.name) = lower(area.name) AND ST_Covers(area.way, point.way)
      )
    ORDER BY area.osm_id, ST_Area(area.way) DESC, ST_XMin(area.way), ST_YMin(area.way)
  ), candidates AS (
    SELECT osm_id::text AS id, name, amenity, shop, tourism, leisure, aeroway, tags, way
    FROM planet_osm_point
    WHERE name IS NOT NULL AND (amenity IS NOT NULL OR shop IS NOT NULL OR tourism IS NOT NULL
          OR leisure IN ('fitness_centre', 'park')
          OR (aeroway IN ('aerodrome', 'terminal') AND COALESCE(tags->'access', '') NOT IN ('no', 'private', 'military')))
    UNION ALL
    SELECT id, name, amenity, shop, tourism, leisure, aeroway, tags, way FROM named_areas
  )
  SELECT poi.id, poi.name,
         COALESCE(poi.amenity,'') AS amenity, COALESCE(poi.shop,'') AS shop, COALESCE(poi.tourism,'') AS tourism,
         COALESCE(poi.leisure,'') AS leisure, COALESCE(poi.aeroway,'') AS aeroway,
         ST_Y(ST_Transform(poi.way,4326)) AS lat, ST_X(ST_Transform(poi.way,4326)) AS lon,
         COALESCE(poi.tags->'opening_hours', '') AS hours,
         concat_ws(';', poi.tags->'alt_name', poi.tags->'short_name', poi.tags->'official_name', poi.tags->'name:en', poi.tags->'name:es') AS aliases,
         COALESCE(poi.tags->'addr:city', poi.tags->'addr:town', poi.tags->'addr:village', poi.tags->'addr:place', locality.name, '') AS locality,
         COALESCE(poi.tags->'addr:district', poi.tags->'addr:county', district.name, '') AS district
  FROM candidates AS poi
  LEFT JOIN LATERAL (
    SELECT boundary.name
    FROM planet_osm_polygon AS boundary
    WHERE boundary.boundary = 'administrative' AND boundary.admin_level IN ('7', '8', '9')
      AND boundary.name IS NOT NULL AND ST_Covers(boundary.way, poi.way)
    ORDER BY boundary.admin_level DESC, ST_Area(boundary.way), boundary.osm_id
    LIMIT 1
  ) AS locality ON true
  LEFT JOIN LATERAL (
    SELECT boundary.name
    FROM planet_osm_polygon AS boundary
    WHERE boundary.boundary = 'administrative' AND boundary.admin_level = '4'
      AND boundary.name IS NOT NULL AND ST_Covers(boundary.way, poi.way)
    ORDER BY ST_Area(boundary.way), boundary.osm_id
    LIMIT 1
  ) AS district ON true
  WHERE poi.name <> ''
    -- Street furniture: OSM tags these the same way it tags real places, so
    -- they pass the 'has a name' check above whenever a contributor copies
    -- the tag itself into the name (amenity=bench name=bench, etc. — this is
    -- exactly how two such nodes made it into search once before: confirmed
    -- via a live search-history entry that traced back to these tags, though
    -- by the time this filter was added the live index had already moved on
    -- from that snapshot and the two nodes' name fields had since been
    -- cleared upstream in OSM). None of these are things a user would ever
    -- search for or navigate to, unlike e.g. a named 'Purified Drinking
    -- Water Refill' shop or 'Orange Walk Clock' landmark — both of which use
    -- amenity tags from this same 'street furniture' family (drinking_water,
    -- clock) but carry real, specific names and so are deliberately NOT
    -- excluded here; only tags with zero legitimately-named uses in Belize's
    -- current OSM data are listed.
    -- lower(trim(...)), not a plain NOT IN — amenity values are free-text
    -- contributor input, and 'Bench' or 'bench ' (stray case/whitespace)
    -- would otherwise sail through this exact exclusion list undetected,
    -- reproducing the same junk this filter exists to catch. Found in
    -- review, applied defensively even though no current row in this
    -- extract actually has such a variant (checked directly).
    AND (amenity IS NULL OR lower(trim(amenity)) NOT IN (
      'bench', 'waste_basket', 'waste_disposal', 'recycling',
      'bicycle_parking', 'bicycle_repair_station', 'fire_hydrant',
      'telephone', 'grit_bin'
    ))
) TO STDOUT WITH (FORMAT csv, HEADER true)
" > "$CSV_PATH"

"$PYTHON_BIN" "$ROOT_DIR/scripts/build_poi_index.py" "$CSV_PATH" "$COLLECTION" "$SOURCE_VERSION"

if [[ -n "${OVERTURE_PLACES_PATH:-}" ]]; then
  "$PYTHON_BIN" "$ROOT_DIR/scripts/merge_overture_places.py" "$COLLECTION" "$OVERTURE_PLACES_PATH" \
    "${OVERTURE_SOURCE_VERSION:?provide the Overture release ID}" \
    "${BELIZE_BOUNDARY_PATH:-$ROOT_DIR/data/overture/belize-boundary.geojson}"
fi
"$PYTHON_BIN" "$ROOT_DIR/scripts/apply_poi_profiles.py" "$COLLECTION"

if [[ "${POI_STAGE_ONLY:-0}" != 1 ]]; then
  "$PYTHON_BIN" "$ROOT_DIR/scripts/publish_poi_index.py" "$COLLECTION"
fi
