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

Use [reviewed additions](reviewed_additions.json) when a place is absent
from both datasets and a source confirms its map position. The build imports
these as reviewed records after applying profiles and exclusions. It uses an
upstream record if that source adds the same name or a known alias within
75 metres. Each addition identifies its coordinate source. A property-level
pin takes visitors to the shared site when an indoor venue has no separate
mapped entrance.

Clinic hours have their own label in the app. They do not determine the
open or closed status of the whole facility. Review route entrances before
changing coordinates. [Orange Walk pilot](../docs/research/19-naver-kakao-follow-up.md#orange-walk-pilot-candidate)

The Belize rollout started in Orange Walk and expanded through all six
districts, including Ambergris Caye and Caye Caulker. The reviewed profiles
cover named public services, transport stops, visitor sites and landmarks.
Source links in each profile identify where the details were checked.

| Area | New profiles | Examples |
|---|---:|---|
| Orange Walk | 8 | Las Banquitas, the town clock, People's Stadium, the fire station and the Lamanai visitor area |
| Corozal | 5 | Cerro Maya, Santa Rita, the House of Culture, the hospital and the post office |
| Belize District mainland | 10 | The Museum of Belize, Museum of Belizean Art, the Belize Zoo, KHMH and both Belize City-area airports |
| Cayo | 13 | San Ignacio Market, Cahal Pech, Xunantunich and Caracol visitor centers, Western Regional Hospital and Belmopan Bus Station |
| Stann Creek | 5 | Gulisi Garifuna Museum, Cockscomb Basin, Southern Regional Hospital and the Dangriga and Placencia airports |
| Toledo | 5 | Maura Lopez Market, Punta Gorda Hospital and Airport, Nim Li Punit Visitor Center and Lubaantun |
| Cayes and reef | 12 | John Greif II Airport, the San Pedro and Caye Caulker ferry terminals, Secret Beach, Hol Chan Cut, Shark Ray Alley and the Great Blue Hole |

The index also applies [reviewed place exclusions](misplaced_places.json).
Each entry identifies a misplaced listing and the corresponding OpenStreetMap
feature. The staged build drops the listing only while its source, name and
coordinates match the observed record. If the provider moves or renames the
listing, the build retains it for review. When an obsolete OpenStreetMap
reference has a reviewed replacement, the search uses the replacement's
coordinates and details. [OpenStreetMap licensing](https://www.openstreetmap.org/copyright) · [Overture attribution](https://docs.overturemaps.org/attribution/)

### Access and coverage checks

The staged release contained 65 reviewed profiles including the original
pilot. Through the mobile search code, 104 of 111 tested names and aliases
ranked the reviewed record first. The remaining seven ranked it second.
All 92 exact map-feature lookups in the run returned the reviewed record.

- Lamanai's mapped restaurant in Orange Walk Town and the reserve near Indian
  Church are separate search results. A drive from San Carlos reached the
  mapped gate. The test walk from that gate to the museum was about 420 m.
- The Cerro Maya result pins the site's museum. The tested drive ended about
  200 m away and the tested walking route ended about 9 m away. At Xunantunich
  those distances were about 106 m and 24 m. The results describe the routing
  graph. They do not establish that the gates or ferry are operating today.
- The Great Blue Hole result points to Lighthouse Reef Atoll. The driving
  query from Belize City returned no usable route.

### Nationwide directory and category review

The next pass added 48 profiles and brought the reviewed total to 113.
The full staged rebuild contains 12,262 search records. It includes 158
park listings, compared with 65 in the previous development index, and
adds dedicated categories for 35 gyms and 32 libraries. The counts reflect
search records from open datasets. Individual review is recorded on each
enriched profile.

The review matched police stations and library branches to their public
directories. It also added operator-backed information for restaurants,
cafés, gyms and visitor sites. The search no longer merges a known library
with a nearby known park just because their names are similar. In Punta
Gorda, both the public library and Central Park remain searchable. [Belize
Police Department](https://www.belizepolice.bz/contact-us/) · [Belize National
Library Service](https://www.bnlsis.org/libraries)

- The city council's published stop for the inter-town Orange Walk service
  matches the vicinity of the Dunn Street terminal. The Sugar City terminal
  remains searchable for village connections. [Council timetable](https://publictransport.belizecitycouncil.org/20260711-20271231/ow-to-bmp.html)
- Orange Walk Post Office now has the published branch number and hours. A
  geotagged 2023 photograph shows the signed post office and street-facing
  steps beside the mapped building. The duplicate pin lies inside Town Hall.
  The current condition of the entrance still needs a field check. [Belize
  Postal Service](https://www.belizepostalservice.gov.bz/careers) · [Post office
  photograph](https://www.flickr.com/photos/courthouselover/52740461467/)
- San Pedro Belize Express now points to its published departure address at
  111 North Front Street in Belize City. The passenger entrance at the
  address still needs a field check. [Operator
  timetable](https://belizewatertaxi.com/info/schedule)
- Rio Blanco National Park appears as a distinct destination. The visitor
  entrance and a current gym pin in Punta Gorda remain open checks.
- Common civic searches such as “Town Hall” and “Post Office” prefer results
  near the map centre. Full names and aliases keep their normal ranking.

### Local search and route endpoint checks

The staged build returned the intended place for 255 name and alias queries.
All 114 exact place names ranked first. Twelve additional checks covered civic
shorthand and terminal searches across the districts and San Pedro. These
checks used the mobile search code against Typesense and Nominatim.

Eleven Valhalla checks covered driving and walking endpoints. The Orange
Walk Post Office walk ended 11 metres from the building pin. At 111 North
Front Street, the test walk ended within 2 metres of the published address
pin and the test drive within 7 metres. The Caribbean Sprinter test reached
its separate stop by the Swing Bridge. The mapped walk at Rio Blanco reached
the trail network about 61 metres from the park pin. These are routing graph
distances and leave the current conditions at the entrances open for field
verification.

## Category taxonomy (docs/PLAN.md Phase 2 item 6)

The index maps source tags to a fixed set of categories. The OSM mapping in
`scripts/build_poi_index.py` includes named parks, fitness centres, bus
stations, aerodromes and terminals. Each indexed record keeps its source
tag in `osm_tag`. Unrecognized amenity, shop and tourism tags fall into
`other`. Libraries and gyms are available through the mobile nearby shortcuts.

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
It reads the primary category from `taxonomy` in Overture schema v2 and
from `categories` in older extracts, with `basic_category` as a fallback.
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
