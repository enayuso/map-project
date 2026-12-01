#!/usr/bin/env python3
"""Replay approved corrections and publish a staged Typesense collection."""
import json
import os
import subprocess
import sys
from urllib.parse import quote, urlencode

from build_poi_index import LIVE_ALIAS, staged_collection, typesense_request

# Matches the transaction lock taken by both moderator entry points.
CORRECTION_LOCK = 64420001


def replay_and_publish(collection: str, apply_edge=None) -> None:
    status, body = typesense_request("GET", f"/collections/{collection}")
    if status != 200 or json.loads(body).get("num_documents", 0) == 0:
        raise RuntimeError(f"{collection} is unavailable or empty.")
    params = urlencode({"q": "*", "query_by": "name,aliases,locality,district", "per_page": 1})
    status, body = typesense_request("GET", f"/collections/{collection}/documents/search?{params}")
    if status != 200 or not json.loads(body).get("hits"):
        raise RuntimeError(f"{collection} did not pass the search smoke test.")

    # Keep the database session open while changing the alias so a moderator
    # cannot apply an edit to the old collection between replay and publication.
    command = [
        "docker", "exec", "-i", os.environ.get("POI_CORRECTIONS_DB_CONTAINER", "belize-postgis"),
        "sh", "-c", 'exec psql -XqAt -v ON_ERROR_STOP=1 -U "$POSTGRES_USER" -d "$POSTGRES_DB"',
    ]
    with subprocess.Popen(command, stdin=subprocess.PIPE, stdout=subprocess.PIPE, text=True) as db:
        try:
            db.stdin.write(f"BEGIN; SET LOCAL lock_timeout = '15s'; SELECT pg_advisory_xact_lock({CORRECTION_LOCK});\n")
            db.stdin.write("""
SELECT coalesce(json_agg(patch), '[]'::json)
FROM (
  SELECT DISTINCT ON (poi_id, field) poi_id, field, suggested_value
  FROM poi_corrections
  WHERE status = 'approved' AND field IN ('name', 'category', 'hours')
  ORDER BY poi_id, field, reviewed_at DESC NULLS LAST, id DESC
) AS patch;
""")
            db.stdin.flush()
            # The lock is a void SELECT, so psql emits an empty line for it.
            records = db.stdout.readline().strip() or db.stdout.readline().strip()
            if not records:
                raise RuntimeError("Could not read approved corrections. Check the database and migrations.")
            skipped = 0
            for row in json.loads(records):
                path = f"/collections/{collection}/documents/{quote(row['poi_id'], safe='')}"
                patch = json.dumps({row["field"]: row["suggested_value"]}).encode()
                status, _ = typesense_request("PATCH", path, patch)
                if status == 404:
                    skipped += 1  # The upstream POI is absent from this release.
                elif status != 200:
                    raise RuntimeError(f"Correction replay failed (HTTP {status}); the alias was left alone.")
            previous = read_alias()
            switch_alias(collection)
            try:
                if apply_edge:
                    apply_edge()
            except Exception:
                if previous:
                    switch_alias(previous)
                else:
                    status, _ = typesense_request("DELETE", f"/aliases/{LIVE_ALIAS}")
                    if status not in (200, 404):
                        raise RuntimeError("Caddy rejected the candidate and the alias rollback failed.")
                raise
            print(f"Published {collection}; {skipped} corrections refer to absent POIs.")
        finally:
            db.stdin.close()  # Ends the session and releases its transaction lock.


def read_alias():
    status, body = typesense_request("GET", f"/aliases/{LIVE_ALIAS}")
    if status == 404:
        return None
    if status != 200:
        raise RuntimeError(f"Could not read {LIVE_ALIAS} (HTTP {status}).")
    return json.loads(body)["collection_name"]


def switch_alias(collection: str) -> None:
    status, _ = typesense_request("PUT", f"/aliases/{LIVE_ALIAS}", json.dumps({"collection_name": collection}).encode())
    if status not in (200, 201):
        raise RuntimeError(f"Could not switch {LIVE_ALIAS} (HTTP {status}).")


if __name__ == "__main__":
    if len(sys.argv) != 2:
        sys.exit("Usage: publish_poi_index.py STAGED_COLLECTION")
    replay_and_publish(staged_collection(sys.argv[1]))
