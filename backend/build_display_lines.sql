-- Rebuild the line tiles after an OSM import. Raw OSM and routing data remain separate.
\set ON_ERROR_STOP 1
BEGIN;

CREATE SCHEMA IF NOT EXISTS map_display;

CREATE TEMP TABLE display_boundaries (
    overview geometry(Polygon, 3857) NOT NULL,
    detail geometry(Polygon, 3857) NOT NULL
) ON COMMIT DROP;

SELECT set_config('belizemap.overview_boundary', :'overview_boundary', true) AS used_overview_boundary \gset

DO $build$
DECLARE
    overview_line geometry;
    detail_line geometry;
    overview_polygon geometry;
    detail_polygon geometry;
    endpoints geometry[];
    east_edge double precision := -87.4;
    belmopan geometry := ST_SetSRID(ST_Point(-88.77, 17.25), 4326);
    melchor geometry := ST_SetSRID(ST_Point(-89.154, 17.072), 4326);
    chetumal geometry := ST_SetSRID(ST_Point(-88.294, 18.507), 4326);
BEGIN
    -- Natural Earth's displayed land boundary is one continuous line from
    -- the Sarstoon to the Caribbean. Close it east across the sea.
    overview_line := ST_LineMerge(ST_GeomFromGeoJSON(current_setting('belizemap.overview_boundary')));
    IF ST_GeometryType(overview_line) <> 'ST_LineString'
        OR ST_XMax(overview_line) >= east_edge THEN
        RAISE EXCEPTION 'Expected a continuous overview boundary west of %', east_edge;
    END IF;
    overview_polygon := ST_MakePolygon(ST_AddPoint(ST_AddPoint(ST_AddPoint(overview_line,
        ST_SetSRID(ST_Point(east_edge, ST_Y(ST_EndPoint(overview_line))), 4326)),
        ST_SetSRID(ST_Point(east_edge, ST_Y(ST_StartPoint(overview_line))), 4326)),
        ST_StartPoint(overview_line)));

    -- Match the detailed map's OpenStreetMap boundary. The extract currently
    -- has two gaps offshore. Only join the expected endpoints, east of land.
    SELECT ST_LineMerge(ST_Union(ST_Transform(way, 4326))) INTO detail_line
    FROM public.planet_osm_line WHERE osm_id = -287827;
    IF ST_GeometryType(detail_line) = 'ST_LineString' AND ST_IsRing(detail_line) THEN
        detail_polygon := ST_MakePolygon(detail_line);
    ELSE
        SELECT array_agg(point ORDER BY ST_X(point)) INTO endpoints
        FROM ST_Dump(detail_line) AS line
        CROSS JOIN LATERAL (VALUES (ST_StartPoint(line.geom)), (ST_EndPoint(line.geom))) AS ends(point);

        IF array_length(endpoints, 1) IS DISTINCT FROM 4
            OR NOT ST_DWithin(endpoints[1], ST_SetSRID(ST_Point(-88.21344, 15.93426), 4326), 0.01)
            OR NOT ST_DWithin(endpoints[2], ST_SetSRID(ST_Point(-88.07383, 16.02956), 4326), 0.01)
            OR NOT ST_DWithin(endpoints[3], ST_SetSRID(ST_Point(-87.82013, 18.19171), 4326), 0.01)
            OR NOT ST_DWithin(endpoints[4], ST_SetSRID(ST_Point(-87.80877, 18.19145), 4326), 0.01) THEN
            RAISE EXCEPTION 'Belize OSM relation 287827 has unexpected gaps';
        END IF;
        SELECT geom INTO detail_polygon
        FROM ST_Dump(ST_Polygonize(ARRAY[detail_line,
            ST_MakeLine(endpoints[1], endpoints[2]), ST_MakeLine(endpoints[3], endpoints[4])]))
        WHERE ST_Covers(geom, belmopan);
    END IF;

    IF overview_polygon IS NULL OR detail_polygon IS NULL
        OR NOT ST_IsValid(overview_polygon) OR NOT ST_IsValid(detail_polygon)
        OR NOT ST_Covers(overview_polygon, belmopan) OR NOT ST_Covers(detail_polygon, belmopan)
        OR ST_Covers(overview_polygon, melchor) OR ST_Covers(detail_polygon, melchor)
        OR ST_Covers(overview_polygon, chetumal) OR ST_Covers(detail_polygon, chetumal) THEN
        RAISE EXCEPTION 'Belize road clipping boundary failed validation';
    END IF;
    INSERT INTO display_boundaries VALUES (
        ST_Transform(overview_polygon, 3857), ST_Transform(detail_polygon, 3857)
    );
END;
$build$;

CREATE TABLE IF NOT EXISTS map_display.lines (
    attributes jsonb NOT NULL,
    overview_way geometry(Geometry, 3857),
    detail_way geometry(Geometry, 3857)
);
TRUNCATE map_display.lines;

WITH clipped AS MATERIALIZED (
    SELECT
        jsonb_strip_nulls((to_jsonb(line) - 'way') || jsonb_build_object('tags', line.tags::text)) AS attributes,
        CASE
            WHEN line.highway IS NULL OR ST_CoveredBy(line.way, border.overview) THEN line.way
            WHEN ST_Intersects(line.way, border.overview) THEN
                ST_CollectionExtract(ST_Intersection(line.way, border.overview), 2)
        END AS overview_way,
        CASE
            WHEN line.highway IS NULL OR ST_CoveredBy(line.way, border.detail) THEN line.way
            WHEN ST_Intersects(line.way, border.detail) THEN
                ST_CollectionExtract(ST_Intersection(line.way, border.detail), 2)
        END AS detail_way
    FROM public.planet_osm_line AS line CROSS JOIN display_boundaries AS border
)
INSERT INTO map_display.lines
SELECT attributes,
    CASE WHEN NOT ST_IsEmpty(overview_way) THEN overview_way END,
    CASE WHEN NOT ST_IsEmpty(detail_way) THEN detail_way END
FROM clipped
WHERE NOT ST_IsEmpty(overview_way) OR NOT ST_IsEmpty(detail_way);

CREATE INDEX IF NOT EXISTS map_display_overview_way_idx ON map_display.lines USING gist (overview_way)
    WHERE overview_way IS NOT NULL;
CREATE INDEX IF NOT EXISTS map_display_detail_way_idx ON map_display.lines USING gist (detail_way)
    WHERE detail_way IS NOT NULL;
ANALYZE map_display.lines;

-- Match the style's overview/detail switch and preserve the tile URL and MVT
-- layer name used by the installed apps. PostGIS clips to tile edges here.
CREATE OR REPLACE FUNCTION map_display.line_tile(z integer, x integer, y integer)
RETURNS bytea LANGUAGE sql STABLE PARALLEL SAFE AS $tile$
    WITH bounds AS (
        SELECT ST_TileEnvelope(z, x, y) AS tile, ST_TileEnvelope(z, x, y, margin => 64.0 / 4096) AS buffered
    ), features AS (
        SELECT attributes, overview_way AS way
        FROM map_display.lines, bounds WHERE z < 9 AND overview_way && buffered
        UNION ALL
        SELECT attributes, detail_way AS way
        FROM map_display.lines, bounds WHERE z >= 9 AND detail_way && buffered
    )
    SELECT ST_AsMVT(rows, 'planet_osm_line', 4096, 'geom')
    FROM (
        SELECT attributes, ST_AsMVTGeom(way, tile, 4096, 64) AS geom FROM features, bounds
    ) AS rows;
$tile$;

COMMENT ON FUNCTION map_display.line_tile(integer, integer, integer) IS
    '{"description":"Basemap lines with the road network clipped to the displayed Belize boundary","vector_layers":[{"id":"planet_osm_line","fields":{}}]}';

COMMIT;
