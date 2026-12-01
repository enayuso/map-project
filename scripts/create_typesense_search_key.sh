#!/usr/bin/env bash
# Mint a search-only key for the app's public POI endpoints.
# Set BELIZEMAP_SEARCH_KEY to the returned value when bundling a release.
set -euo pipefail

URL="${TYPESENSE_URL:-http://127.0.0.1:8108}"
ADMIN="${TYPESENSE_ADMIN_KEY:-typesense_dev_local_only}"

resp=$(curl -fsS -X POST "$URL/keys" \
  -H "X-TYPESENSE-API-KEY: $ADMIN" -H "Content-Type: application/json" \
  -d '{"description":"BelizeMap app: search-only on POI collections","actions":["documents:search"],"collections":["pois","pois_live","pois_.*"]}')

python3 - "$resp" <<'PY'
import json, sys
k = json.loads(sys.argv[1])
print("Search-only key created.")
print("  id:   ", k["id"])
print("  value:", k["value"], " <- set BELIZEMAP_SEARCH_KEY when building a release; it is not shown again")
PY
