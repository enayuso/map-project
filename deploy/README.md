# Deploying BelizeMap

The public edge serves tiles, routing, geocoding, POI search, and the app API
from one HTTPS origin. Run the app database, Typesense, and sharing services
on private Docker networks. Prepare and test a candidate before sending
public traffic to it.

## Release settings

- Run `scripts/create_shared_lists_table.sh` against the app database before
  bringing up the updated app API. The migration preserves existing share
  codes as read-only. Distribute the updated mobile clients alongside the API
  so new lists can store the separate owner token. Make list and correction
  checks against an isolated candidate before promotion.
- Set the production Postgres password, `MARTIN_DATABASE_URL` with the
  percent-encoded password where the legacy Martin stack is used, and the
  matching `sharing/.env` database password.
- Use a non-development Typesense admin key for indexing and moderation.
  Run `scripts/create_typesense_search_key.sh` with that key to mint the public
  search-only key. The public edge exposes the POI search path.
- For FastAPI behind the Docker-network Caddy edge, configure its trusted proxy
  setting and set `CORS_ORIGINS=` when browser clients use the same origin.
  Check the resolved Compose configuration without including secrets in logs.
- The mobile release bundle requires `BELIZEMAP_API_ORIGIN` and
  `BELIZEMAP_SEARCH_KEY`. Export them in the shell or CI job that invokes
  Xcode, Gradle, or Metro. A release build rejects the development key.
- For release weather, set `OPEN_METEO_CUSTOMER_KEY` in `sharing/.env` using
  a licensed customer plan.
  Set `OPEN_METEO_AIR_QUALITY=true` only if the plan includes the air-quality
  product. Rebuild the sharing service and check the public `/api/config`
  response for `capabilities.weatherForecast` and `capabilities.weatherAirQuality`.
  Mobile releases fetch weather from the BelizeMap origin and the credential
  stays on the server. Development builds use the provider's prototype endpoint.
  [Open-Meteo plans](https://open-meteo.com/en/pricing)

## Map data releases

Use an isolated candidate for each data refresh. The pinned Overture Places
release is selected from its [release calendar](https://docs.overturemaps.org/release-calendar/).
Use Python 3.11 or later with the data build dependencies.

```bash
python3 -m pip install 'osmium==4.3.2' 'overturemaps==2.1.1' 'shapely==2.2.0'
python3 scripts/prepare_map_release.py 2026-11-18.0 data/releases/2026-12-01
```

Set `BELIZEMAP_API_ORIGIN`, `TILE_DB_PASSWORD`, `TYPESENSE_ADMIN_KEY`, and
`VALHALLA_IMAGE` in the build environment. Set `VALHALLA_IMAGE` to the selected
image digest. The candidate uses a separate tile database and geocoder volume.
On ARM hosts use a native PostGIS 16 image via `POSTGIS_IMAGE`; the original
`postgis/postgis:16-3.4` tag is AMD64. The candidate also needs the clipped
water polygon, satellite archive, and glyph fonts described in
[the tile backend README](../backend/README.md).

The public edge gives successful glyph responses a seven-day default and
map tiles a five-minute default. Clients can reuse both across launches and
refresh tiles soon after a data promotion.

```bash
scripts/build_map_release.sh 2026-12-01
python3 scripts/verify_map_release.py --manifest data/releases/2026-12-01
```

The builder exports POIs into a new Typesense collection. Each candidate
stores its source checksum, source timestamp, Overture release and search
collection. It copies the Martin config, satellite archive, glyph fonts,
water geometry, display-line inputs and rendered styles into its own
`tiles/` directory and records their SHA-256 checksums. Build a fresh
candidate before promoting a snapshot created with the old shared mounts. Candidate ports default to 3300 for tiles, 8302 for routing and
8382 for geocoding. Set `MAP_TILE_PORT`, `MAP_ROUTE_PORT`, and
`MAP_GEOCODER_PORT` to run multiple candidates side-by-side, and pass the
matching URLs to the verifier.

## Promote and roll back

Create the `belizemap_data_edge` Docker network during the first build. Set
`DOMAIN` in `deploy/.env` and start the edge with
`docker compose -f deploy/docker-compose.prod.yml --env-file deploy/.env up -d`.
Run the promotion command before directing public traffic to a new edge.
For a legacy deployment retaining its original router and geocoder, attach
their existing Compose networks to `belize-edge` until the first promotion.

```bash
python3 scripts/promote_map_release.py data/releases/2026-12-01 \
  --tiles http://127.0.0.1:3300 --routing http://127.0.0.1:8302 \
  --geocoder http://127.0.0.1:8382
```

Promotion repeats the checks, replays approved edits, and changes the public
tile, geocoding and routing destinations in Caddy. Search always follows
the `pois_live` Typesense alias, which the promotion and moderation tools
also use. For an existing edge with a hard-pinned search collection, use
the promotion command to load the alias-based Caddy config. Keep the
former candidate and collection available. To roll back, rerun promotion
against that candidate and its ports. Caddy resumes the last applied routes
from its persistent configuration volume.

Schedule nightly app database backups with `scripts/backup_db.sh`, run
`cleanup_expired_shares.sh` and `purge_deleted_profiles.sh` at the intervals
documented in those scripts, and monitor `/api/health` and the actual map
service endpoints. Review new OSM data regularly and publish only when the
candidate passes. Recheck operator schedules at least every 60 days.

## Sharing release settings

Set `BELIZEMAP_ENVIRONMENT=production`, `BELIZEMAP_SUPPORT_EMAIL` and
`BELIZEMAP_GOVERNING_JURISDICTION` in the sharing service environment.
Verify the public Terms, Privacy Policy and Support pages before release.
Set `RESEND_API_KEY` and `RESEND_FROM_EMAIL` to a verified Resend sender
and test delivery with a release test account. Verification signup and
resend return a temporary failure if the provider is unavailable.

Apply `scripts/create_location_shares_table.sh` before deploying the
sharing service, then distribute the app that creates shares at
`POST /shares/owned`. Clients that already send the owner-token contract
can still create shares through `POST /shares`. Clients that predate owner
tokens need an app update to create new shares. Existing legacy codes
continue to work for viewing until they expire.

For database recovery, first use `scripts/restore_db.sh` with its default
scratch database. The restore adds the owner-token column to older
location-share tables in the same transaction as the imported data. Verify
that the scratch database restored successfully before using the archive
for recovery. Backups keep the schema for live sharing and omit active
share rows. Restore invalidates any live-share codes imported from older
archives so a previously stopped share cannot become visible again.

Set `TRUSTED_PROXIES` to the edge proxy's address or dedicated CIDR. The
application validates the forwarded address itself. Keep the backend
reachable only from that proxy and local administration.
