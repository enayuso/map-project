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

## 2. Secrets and hardening (never the dev defaults)
| Where | Set |
|---|---|
| `backend/.env` | a real `DB_PASSWORD` (the dev one is `devpass123`) |
| `sharing/.env` | `DB_PASSWORD` (same), `ADMIN_TOKEN` (long random; gates `/admin` and the console), `RESEND_API_KEY` (email codes), **`TRUSTED_PROXIES=*`** (so the rate limiter keys on the real client behind Caddy — safe only because the port is bound to loopback / the internal docker network), **`CORS_ORIGINS=`** (empty: the app is not a browser and `/admin` is same-origin, so production needs no cross-origin access), `TYPESENSE_API_KEY` (the real admin key the service uses to apply approved edits), and `TTS_API_KEY`/`TTS_BASE_URL` only if you want the optional cloud voice |
| Typesense | run `TYPESENSE_ADMIN_KEY=<admin key> scripts/create_typesense_search_key.sh`, paste the printed **search-only** key into `TYPESENSE_SEARCH_KEY` in `mobile/src/config.ts`, then rebuild the app. (An app bundle is public; this key can search `pois` and nothing else — verified: search 200, write/delete/list-keys 401.) Change the Typesense bootstrap key in `search/docker-compose.yml` away from the dev value. |

Verified locally with `DOMAIN=localhost` (Caddy's internal CA): all five path prefixes answer over HTTPS, and 21 requests each spoofing a different `X-Forwarded-For` still hit the rate limit on the 21st (Caddy overwrites the header with the real client address, and the service only believes a trusted proxy's last entry).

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
- **Backups** (scripts exist and are tested): `scripts/backup_db.sh` dumps the app's own tables (profiles, sessions, lists, hazards, corrections, config, client errors — not the rebuildable OSM tables) to `backups/`, keeping the newest 14. Cron it nightly, e.g. `0 3 * * * /path/to/repo/scripts/backup_db.sh >> /var/log/belize-backup.log 2>&1`, and copy `backups/` off the machine. **Test a restore before you need it:** `scripts/restore_db.sh backups/<file>.sql.gz` restores into a scratch database (`belize_restore_test`) and refuses the live one without `--force`; compare row counts, then `dropdb`. (Verified here: all 9 tables matched.)
- Cron the cleanup jobs: `scripts/cleanup_expired_shares.sh` (hourly) and `scripts/purge_deleted_profiles.sh` (daily).
- An uptime check on `https://your.domain/api/health`.
- Re-import OSM / rebuild Nominatim & Valhalla on a schedule (still manual scripts — see each service's README).
- Turn on `errorReporting` in the console only after the Privacy Policy and App Store privacy answers match (see `docs/research/15`, section 8).
