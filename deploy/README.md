# Deploying BelizeMap (preparation only)

Nothing here has been deployed — it needs a server and a domain, which are yours
to provide. This folder makes the step mechanical. Everything runs on one small
machine today (Postgres+PostGIS, Martin, Nominatim, Typesense, Valhalla, the
`sharing` FastAPI service); sizing from the current data: roughly 4 GB RAM and
10-15 GB disk for the Belize extract, more headroom if you add the satellite
mosaic (`data/satellite/*.mbtiles`).

## 1. The server
- Any Linux VM with Docker + Docker Compose; open ports 80 and 443 only.
- Clone the repo; build the data exactly as in each service's README
  (`backend/`, `geocoding/`, `search/`, `routing/`, `sharing/`), or copy the
  prepared volumes/data directories over.

## 2. Secrets (never the dev defaults)
| Where | Set |
|---|---|
| `backend/.env` | a real `DB_PASSWORD` (the dev one is `devpass123`) |
| `sharing/.env` | `DB_PASSWORD` (same), `ADMIN_TOKEN` (long random; gates `/admin` and the console), `RESEND_API_KEY` (email codes), `TTS_API_KEY`/`TTS_BASE_URL` only if you want the optional cloud voice |
| Typesense | create a **search-only scoped API key** and put *that* in `mobile/src/search/api.ts` and `mobile/src/meetup/api.ts` instead of the dev key (the key ships inside the app) |
| `sharing/app/main.py` | tighten the wide-open dev CORS (`allow_origins=["*"]`) |

## 3. HTTPS edge
```bash
cp deploy/.env.example deploy/.env      # set DOMAIN=your.domain
docker compose -f deploy/docker-compose.prod.yml --env-file deploy/.env up -d
```
Caddy obtains the certificate and serves one origin:

| Path | Service |
|---|---|
| `/martin/*` | Martin — tiles, fonts, style JSON |
| `/valhalla/*` | routing |
| `/nominatim/*` | geocoding |
| `/typesense/*` | POI search |
| `/api/*` | `sharing` (config, hazards, lists, profiles, `/admin`) |

## 4. Point the app at it
1. Set `PRODUCTION_ORIGIN = 'https://your.domain'` in `mobile/src/config.ts`.
2. Re-render the map styles for that origin and restart Martin (it serves the
   offline-download style too): `python3 scripts/render_styles.py https://your.domain`
   (writes `styles/*.json` and the app's bundled copies).
3. Build release binaries (`./gradlew assembleRelease` / Xcode archive). With
   `https://` the Android network-security config no longer needs its loopback
   cleartext exception.

## 5. Before real users
- Back up Postgres (`pg_dump` of the `belize` database on a schedule) and the `sharing` tables (`profiles`, `app_config`, ...).
- Run `scripts/cleanup_expired_shares.sh` and `scripts/purge_deleted_profiles.sh` from cron.
- Re-import OSM / rebuild Nominatim & Valhalla on a schedule (still manual scripts).
- Turn on `errorReporting` in the console only after the Privacy Policy and App
  Store privacy answers match (see `docs/research/15`, section 8).
