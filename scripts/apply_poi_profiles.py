#!/usr/bin/env python3
"""Apply reviewed additions and place details to a staged search index."""

import json
from pathlib import Path
import sys
import unicodedata
from urllib.parse import quote, urlencode

from build_poi_index import import_documents, lookup_id, staged_collection, typesense_request

PROFILES = Path(__file__).resolve().parent.parent / "search" / "reviewed_places.json"
EXCLUSIONS = PROFILES.with_name("misplaced_places.json")
ADDITIONS = PROFILES.with_name("reviewed_additions.json")


def place_names(document: dict) -> set[str]:
    names = set()
    for name in [document["name"], *document.get("aliases", [])]:
        folded = unicodedata.normalize("NFKD", name.casefold())
        names.add("".join(character for character in folded if character.isalnum()))
    names.discard("")
    return names


def add_reviewed_places(collection: str, entries: dict) -> int:
    collection = staged_collection(collection)
    documents = []
    for place_id, entry in entries.items():
        lat, lon = entry["location"]
        params = urlencode({
            "filter_by": f"location:({lat},{lon},0.075 km) && source:=[osm,overture]",
            "include_fields": "id,name,aliases",
        })
        status, body = typesense_request("GET", f"/collections/{collection}/documents/export?{params}")
        if status != 200:
            raise RuntimeError(f"Could not check for an upstream match for {place_id} (HTTP {status}).")
        names = place_names(entry)
        duplicate = next((
            document for document in (json.loads(line) for line in body.splitlines() if line.strip())
            if names & place_names(document)
        ), None)
        if duplicate:
            # A rerun may find an upstream entry that just arrived. Retire the
            # reviewed ID in this candidate so there is one search result.
            path = f"/collections/{collection}/documents/{quote(place_id, safe='')}"
            status, _ = typesense_request("DELETE", path)
            if status not in (200, 404):
                raise RuntimeError(f"Could not retire reviewed addition {place_id} (HTTP {status}).")
            print(f"Used upstream place {duplicate['id']} for {place_id}.")
            continue
        documents.append({
            **entry,
            "id": place_id,
            "source": "reviewed",
            "osm_tag": f"reviewed_place={entry['category']}",
        })

    import_documents(collection, documents, "upsert")
    return len(documents)


def apply_profiles(collection: str, entries: dict, exclusions: dict | None = None) -> int:
    collection = staged_collection(collection)
    updates = {}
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
        updates[place_id] = {
            **{key: value for key, value in profile.items() if key not in ("expected_name", "aliases")},
            "id": place_id,
            "aliases": [alias for alias in aliases if alias.casefold() != name.casefold()],
        }
    deletions = []
    for place_id, reviewed in (exclusions or {}).items():
        path = f"/collections/{collection}/documents/{quote(place_id, safe='')}"
        status, body = typesense_request("GET", path)
        if status == 404:
            continue
        if status != 200:
            raise RuntimeError(f"Could not read misplaced place {place_id} (HTTP {status}).")
        document = json.loads(body)
        source = reviewed.get("expected_source", "overture")
        # Upstream can fix the location while retaining its ID.
        matches = (
            document["source"] == source
            and document["name"] == reviewed["expected_name"]
            and document["location"] == reviewed["expected_location"]
        )
        if not matches:
            print(f"Misplaced place {place_id} changed. Retained for review.", file=sys.stderr)
            continue
        replacement = reviewed.get("replacement_id")
        if replacement:
            target = updates.get(replacement)
            if not target or source != "osm":
                raise RuntimeError(f"Misplaced place {place_id} needs a reviewed OpenStreetMap replacement.")
            osm_id = lookup_id(place_id)
            osm_kind = {"N": "node", "W": "way", "R": "relation"}[osm_id[0]]
            target.setdefault("obsolete_osm_refs", []).append(f"{osm_kind}/{osm_id[1:]}")
        deletions.append((place_id, path, source))

    import_documents(collection, list(updates.values()), "update")
    for place_id, path, source in deletions:
        status, _ = typesense_request("DELETE", path)
        if status not in (200, 404):
            raise RuntimeError(f"Could not remove misplaced place {place_id} (HTTP {status}).")
        print(f"Excluded misplaced {source} place {place_id} from {collection}.")
    return len(updates)


if __name__ == "__main__":
    if len(sys.argv) != 2:
        sys.exit("Usage: apply_poi_profiles.py STAGED_COLLECTION")
    count = apply_profiles(sys.argv[1], json.loads(PROFILES.read_text()), json.loads(EXCLUSIONS.read_text()))
    print(f"Applied {count} reviewed place profiles.")
    additions = add_reviewed_places(sys.argv[1], json.loads(ADDITIONS.read_text()))
    print(f"Indexed {additions} reviewed additions.")
