#!/usr/bin/env bash
# Mints a Typesense API key that can ONLY search the `pois` collection — the key the mobile
# app should ship with instead of the admin/dev key (an app bundle is public: anything in it
# can be extracted, so it must be unable to write or delete). Typesense shows a key's value
# exactly once, at creation, so copy it straight into mobile/src/config.ts
# (TYPESENSE_SEARCH_KEY). Re-run to rotate; delete old keys with
#   curl -X DELETE -H "X-TYPESENSE-API-KEY: $ADMIN" $URL/keys/<id>
#
#   TYPESENSE_ADMIN_KEY=<admin key> [TYPESENSE_URL=http://127.0.0.1:8108] scripts/create_typesense_search_key.sh
set -euo pipefail

URL="${TYPESENSE_URL:-http://127.0.0.1:8108}"
ADMIN="${TYPESENSE_ADMIN_KEY:-typesense_dev_local_only}"

resp=$(curl -fsS -X POST "$URL/keys" \
  -H "X-TYPESENSE-API-KEY: $ADMIN" -H "Content-Type: application/json" \
  -d '{"description":"BelizeMap app: search-only on pois","actions":["documents:search"],"collections":["pois"]}')

python3 - "$resp" <<'PY'
import json, sys
k = json.loads(sys.argv[1])
print("Search-only key created.")
print("  id:   ", k["id"])
print("  value:", k["value"], " <- put this in mobile/src/config.ts (TYPESENSE_SEARCH_KEY); it is not shown again")
PY
