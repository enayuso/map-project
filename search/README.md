# POI/Place Search (Phase 2): Typesense

Fast, typo-tolerant, prefix-search index over Belize's named POIs (restaurants, shops, hotels, etc.) — a separate concern from [Nominatim](../geocoding/) address geocoding. Chosen over Elasticsearch/Solr per [docs/research/03-geocoding-search.md](../docs/research/03-geocoding-search.md): at Belize's POI volume (low thousands, not millions), Typesense's zero-config typo tolerance and prefix search win over Elasticsearch's much heavier ops footprint.

## Start it

```bash
cd search
docker compose up -d
```

Joins the [Phase 1 backend](../backend/)'s Docker network (`backend_default`) so the indexing script can reach PostGIS by hostname. API on **http://127.0.0.1:8108** (dev API key: `typesense_dev_local_only`, sent as the `X-TYPESENSE-API-KEY` header).

## Build the index

Start PostGIS and Typesense, import the OSM extract, and run the POI corrections
migration once. Name each build with a new collection ID and pass the source
timestamp from the extract or snapshot manifest.

```bash
../scripts/reindex_pois.sh pois_20261201 2026-11-30T21:26:17Z
```

The script builds a new collection, checks it, replays approved corrections,
and changes the `pois_live` alias. Previous collections remain available for
rollback. Use `POI_STAGE_ONLY=1` when building a candidate for a coordinated
tile, geocoding, routing, and search release. Keep the Typesense admin key
on the indexing host and pass it as `TYPESENSE_ADMIN_KEY`.

**Street-furniture exclusion**: the export also excludes a fixed list of amenity tags that are never a real destination — `bench`, `waste_basket`, `waste_disposal`, `recycling`, `bicycle_parking`, `bicycle_repair_station`, `fire_hydrant`, `telephone`, `grit_bin` — regardless of whether they carry a name, since OSM contributors sometimes copy the tag itself into the name field (`amenity=bench name=bench`). Found via the app's own Recent Searches surfacing two literal "bench" entries; traced to two OSM nodes whose `name` had since been cleared upstream (so today's base "must have a non-empty name" filter already excludes them), but the fix is intentionally amenity-based, not name-based, so a future re-tagging can't reintroduce the same junk. The list stops short of amenities that *do* show up with real, specific business names in Belize's current data — `drinking_water` (e.g. "Purified Drinking Water Refill", a real refill shop), `vending_machine`, `clock` (e.g. "Orange Walk Clock", a landmark), `shelter`, `hunting_stand` — excluding those wholesale would have dropped genuine destinations, confirmed by checking each candidate tag's actual named rows in PostGIS before deciding.

## Reviewed place details

Keep source-backed corrections in [reviewed_places.json](reviewed_places.json).
The index builder applies them to the staged collection after importing
OpenStreetMap and Overture records. Profiles match a source record ID and
expected name. They can add aliases, addresses, phone numbers, websites, and
opening hours. An absent record is reported and skipped. An unexpected name
change stops the update for review.

Clinic hours have their own label in the app. They do not determine the
open or closed status of the whole facility. Review route entrances before
changing coordinates. [Orange Walk pilot](../docs/research/19-naver-kakao-follow-up.md#orange-walk-pilot-candidate)

## Category taxonomy (docs/PLAN.md Phase 2 item 6)

An 18-category fixed enum (`scripts/build_poi_index.py`'s `AMENITY_MAP`/`SHOP_MAP`/`TOURISM_MAP`), sized like Kakao Local API's `category_group_code` model rather than Naver's freeform hierarchical string (see [research/03-geocoding-search.md](../docs/research/03-geocoding-search.md) for why that's the better template to copy). Every document keeps its source OSM tag (`osm_tag` field) for traceability, and anything amenity/shop/tourism-tagged but not explicitly mapped falls into `other` rather than being silently dropped or excluded.

Historical OSM-only category counts from September 2026:

| Category | Count | | Category | Count |
|---|---:|---|---|---:|
| grocery | 1042 | | healthcare | 49 |
| restaurant | 459 | | transport | 44 |
| other | 440 | | cafe | 44 |
| shop | 366 | | government | 40 |
| attraction | 253 | | pharmacy | 36 |
| hotel_lodging | 250 | | fuel | 33 |
| worship | 134 | | school | 29 |
| bar | 77 | | dive_watersports | 6 |
| bank_atm | 57 | | parking | 4 |

`dive_watersports` being small but present is a nice confirmation this is real Belize data — it exists specifically because of Ambergris Caye's dive-tourism economy (see [research/06-pilot-region-data-audit.md](../docs/research/06-pilot-region-data-audit.md)).

## Overture Places

Use [the release workflow](../deploy/README.md#map-data-releases) to pin and verify an
Overture snapshot. For a standalone reindex, set `OVERTURE_PLACES_PATH`,
`OVERTURE_SOURCE_VERSION`, and `BELIZE_BOUNDARY_PATH` before running the script.
The merge applies the Belize boundary, keeps per-record source metadata and
known licenses, and checks nearby OSM records using an in-memory spatial index.
The raw OSM and Overture sources have separate licensing. See
[Overture attribution](https://docs.overturemaps.org/attribution/) and the
[OSM license](https://www.openstreetmap.org/copyright).

## Verified working (2026-09-09)

- **Prefix search**: `q=Sinatr` → finds "Sinatra Restaurant"
- **Real typo tolerance** (not just prefix): `q=Sinata` (transposed/missing letters) → still finds "Sinatra Restaurant", no special config needed — this is Typesense's out-of-the-box behavior
- **Geo-radius search**: `filter_by=location:(17.4995, -88.19, 3 km)` around Belize City → 489 results across supermarkets, pharmacies, restaurants, hotels, attractions (OSM-only index, 2026-09-09; 1,604 as of 2026-09-10 with the Overture supplement above merged in — same query, real increase, not a typo)

Example query:
```bash
curl -H "X-TYPESENSE-API-KEY: typesense_dev_local_only" \
  --data-urlencode "q=sinata" --data-urlencode "query_by=name" \
  "http://127.0.0.1:8108/collections/pois_live/documents/search" -G
```

The mobile search prioritizes names and aliases, uses locality and district for
disambiguation, and uses the map center to break text relevance ties. Category
search still filters explicitly by radius.
