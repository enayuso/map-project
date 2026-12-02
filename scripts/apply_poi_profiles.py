#!/usr/bin/env python3
"""Apply locally reviewed facts to an existing staged place index."""

import json
from pathlib import Path
import sys
from urllib.parse import quote

from build_poi_index import import_documents, staged_collection, typesense_request

PROFILES = Path(__file__).resolve().parent.parent / "search" / "reviewed_places.json"


def apply_profiles(collection: str, entries: dict) -> int:
    collection = staged_collection(collection)
    updates = []
    for place_id, profile in entries.items():
        path = f"/collections/{collection}/documents/{quote(place_id, safe='')}"
        status, body = typesense_request("GET", path)
        if status == 404:
            print(f"Reviewed place {place_id} is absent from {collection}; skipped.", file=sys.stderr)
            continue
        if status != 200:
            raise RuntimeError(f"Could not read reviewed place {place_id} (HTTP {status}).")

        document = json.loads(body)
        expected_name = profile["expected_name"]
        name = profile.get("name", expected_name)
        if document["name"] not in (expected_name, name):
            raise RuntimeError(f"Reviewed place {place_id} changed names. Recheck the source before indexing.")
        aliases = list(dict.fromkeys([
            *document.get("aliases", []), expected_name, *profile.get("aliases", []),
        ]))
        updates.append({
            **{key: value for key, value in profile.items() if key not in ("expected_name", "aliases")},
            "id": place_id,
            "aliases": [alias for alias in aliases if alias.casefold() != name.casefold()],
        })
    import_documents(collection, updates, "update")
    return len(updates)


if __name__ == "__main__":
    if len(sys.argv) != 2:
        sys.exit("Usage: apply_poi_profiles.py STAGED_COLLECTION")
    print(f"Applied {apply_profiles(sys.argv[1], json.loads(PROFILES.read_text()))} reviewed place profiles.")
