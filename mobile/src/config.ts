/**
 * Single source of truth for where the dev backend lives.
 *
 * Every platform talks to 127.0.0.1. On the iOS Simulator that is the host
 * Mac already; on Android (emulator or USB device) forward the backend ports
 * once per boot/connection:
 *
 *   for p in 3000 8002 8082 8108 8090; do adb reverse tcp:$p tcp:$p; done
 *
 * (10.0.2.2 would work for the emulator's live map, but Martin serves the
 * style files used for offline downloads with 127.0.0.1 baked in, and
 * MapLibre keys its offline cache by URL — so one consistent host is the only
 * way offline packs work. It also keeps USB-attached phones working.)
 * A phone on Wi-Fi only needs a LAN IP / deployed URL here instead.
 */
export const APP_VERSION = '0.0.1';

/**
 * Set to the public https origin for a deployed build (see deploy/README.md),
 * e.g. 'https://api.example.com'. Empty = local dev against 127.0.0.1.
 * The Caddy edge serves each service under a path prefix on that one origin.
 */
export const PRODUCTION_ORIGIN = '';

export const BACKEND_HOST = '127.0.0.1';

const service = (devPort: number, prefix: string) =>
  PRODUCTION_ORIGIN ? `${PRODUCTION_ORIGIN}/${prefix}` : `http://${BACKEND_HOST}:${devPort}`;

export const MARTIN_URL = service(3000, 'martin');
export const VALHALLA_URL = service(8002, 'valhalla');
export const NOMINATIM_URL = service(8082, 'nominatim');
export const TYPESENSE_URL = service(8108, 'typesense');
export const SHARING_URL = service(8090, 'api');

/**
 * The Typesense key shipped inside the app. Local dev uses the dev key; a deployed build
 * MUST replace it with a search-only key from scripts/create_typesense_search_key.sh
 * (an app bundle is public — anything in it can be extracted, so it must not be able to write).
 */
export const TYPESENSE_SEARCH_KEY = 'typesense_dev_local_only';

/**
 * The bundled style JSONs carry the dev Martin origin (they're also served
 * verbatim by Martin). In a production build, point them at the public origin
 * at load time — a no-op in dev. (scripts/render_styles.py rewrites the files
 * themselves too, which is what Martin's offline-download style endpoint needs.)
 */
export function withBackendHost<T>(style: T): T {
  if (!PRODUCTION_ORIGIN) return style;
  return JSON.parse(JSON.stringify(style).split('http://127.0.0.1:3000').join(MARTIN_URL));
}
