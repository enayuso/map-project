#!/usr/bin/env python3
"""
Phase 2: build the Typesense POI/place search index from the Phase 1 PostGIS
data. Run after `scripts/db_exec.sh` has exported named POI points to CSV
(see search/README.md for the full pipeline).

Category taxonomy: a small, fixed, consumer-facing enum (~18 categories,
sized like Kakao's category_group_code model per docs/research/03-geocoding-
search.md) mapped from OSM amenity=*/shop=*/tourism=* tags. Every mapped
POI keeps its source OSM tag for traceability (docs/PLAN.md Phase 2 item 6).
"""

import csv
import json
import os
import re
import sys
import time
from urllib.parse import urlencode
import urllib.error
import urllib.request

TYPESENSE_URL = os.environ.get("TYPESENSE_URL", "http://127.0.0.1:8108").rstrip("/")
TYPESENSE_API_KEY = os.environ.get("TYPESENSE_ADMIN_KEY") or os.environ.get("TYPESENSE_API_KEY", "typesense_dev_local_only")
LIVE_ALIAS = "pois_live"


def staged_collection(value: str) -> str:
    if not re.fullmatch(r"pois_[a-z0-9_]+", value) or value == LIVE_ALIAS:
        raise ValueError("Use a unique versioned collection such as pois_20261201_1200.")
    return value


# OSM tag value -> our category. Checked in order: amenity, then shop, then
# tourism. Anything not listed here (but still amenity/shop/tourism-tagged)
# falls into "other" rather than being dropped, per the plan's "traceability"
# call — we'd rather see it show up as "other" in the data than silently
# vanish, so gaps in this mapping are visible.
AMENITY_MAP = {
    "restaurant": "restaurant", "fast_food": "restaurant",
    "cafe": "cafe",
    "bar": "bar", "pub": "bar",
    "bank": "bank_atm", "atm": "bank_atm",
    "pharmacy": "pharmacy",
    "hospital": "healthcare", "clinic": "healthcare", "dentist": "healthcare", "doctors": "healthcare",
    "school": "school", "college": "school", "university": "school", "kindergarten": "school",
    "fuel": "fuel",
    "parking": "parking",
    "bus_stop": "transport", "bus_station": "transport", "ferry_terminal": "transport",
    "bicycle_rental": "transport", "car_rental": "transport",
    "library": "library",
    "place_of_worship": "worship",
    "townhall": "government", "public_building": "government", "post_office": "government",
    "police": "government", "fire_station": "government",
}
SHOP_MAP = {
    "supermarket": "grocery", "convenience": "grocery", "greengrocer": "grocery",
    "deli": "grocery", "bakery": "grocery", "butcher": "grocery", "variety_store": "grocery",
    "scuba_diving": "dive_watersports",
    "clothes": "shop", "hardware": "shop", "gift": "shop", "jewelry": "shop",
    "mobile_phone": "shop", "car_parts": "shop", "beauty": "shop", "hairdresser": "shop",
    "laundry": "shop", "alcohol": "shop", "art": "shop", "travel_agency": "shop", "yes": "shop",
}
TOURISM_MAP = {
    "hotel": "hotel_lodging", "guest_house": "hotel_lodging", "hostel": "hotel_lodging",
    "motel": "hotel_lodging", "apartment": "hotel_lodging", "chalet": "hotel_lodging", "camp_site": "hotel_lodging",
    "attraction": "attraction", "museum": "attraction", "gallery": "attraction",
    "viewpoint": "attraction", "artwork": "attraction", "information": "attraction",
}


LEISURE_MAP = {"fitness_centre": "fitness", "park": "attraction"}
AEROWAY_MAP = {"terminal": "transport", "aerodrome": "transport"}


def categorize(amenity: str, shop: str, tourism: str, leisure: str = "", aeroway: str = "") -> tuple[str, str]:
    """Returns (category, source_osm_tag)."""
    if amenity and amenity in AMENITY_MAP:
        return AMENITY_MAP[amenity], f"amenity={amenity}"
    if shop and shop in SHOP_MAP:
        return SHOP_MAP[shop], f"shop={shop}"
    if tourism and tourism in TOURISM_MAP:
        return TOURISM_MAP[tourism], f"tourism={tourism}"
    if leisure in LEISURE_MAP:
        return LEISURE_MAP[leisure], f"leisure={leisure}"
    if aeroway in AEROWAY_MAP:
        return AEROWAY_MAP[aeroway], f"aeroway={aeroway}"
    if amenity:
        return "other", f"amenity={amenity}"
    if shop:
        return "other", f"shop={shop}"
    if tourism:
        return "other", f"tourism={tourism}"
    return "other", "untagged"


def typesense_request(method: str, path: str, body: bytes | None = None, content_type: str = "application/json"):
    req = urllib.request.Request(f"{TYPESENSE_URL}{path}", data=body, method=method)
    req.add_header("X-TYPESENSE-API-KEY", TYPESENSE_API_KEY)
    req.add_header("Content-Type", content_type)
    try:
        with urllib.request.urlopen(req, timeout=30) as resp:
            return resp.status, resp.read()
    except urllib.error.HTTPError as e:
        return e.code, e.read()


def create_collection(collection: str):
    schema = {
        "name": staged_collection(collection),
        "fields": [
            {"name": "name", "type": "string"},
            {"name": "category", "type": "string", "facet": True},
            {"name": "osm_tag", "type": "string"},
            {"name": "location", "type": "geopoint"},
            {"name": "source", "type": "string", "facet": True},
            {"name": "hours", "type": "string", "optional": True, "index": False},
            {"name": "hours_kind", "type": "string", "optional": True, "index": False},
            {"name": "address", "type": "string", "optional": True, "index": False},
            {"name": "phone", "type": "string", "optional": True, "index": False},
            {"name": "website", "type": "string", "optional": True, "index": False},
            {"name": "info_source_url", "type": "string", "optional": True, "index": False},
            {"name": "info_verified_on", "type": "string", "optional": True, "index": False},
            {"name": "osm_ref", "type": "string", "optional": True},
            {"name": "obsolete_osm_refs", "type": "string[]", "optional": True, "index": False},
            {"name": "aliases", "type": "string[]", "optional": True},
            {"name": "locality", "type": "string", "optional": True},
            {"name": "district", "type": "string", "optional": True},
            {"name": "source_version", "type": "string", "optional": True, "index": False},
            {"name": "source_license", "type": "string", "optional": True, "index": False},
            {"name": "source_details", "type": "string", "optional": True, "index": False},
        ],
    }
    status, _ = typesense_request("POST", "/collections", json.dumps(schema).encode())
    if status != 201:
        raise RuntimeError(f"Typesense could not create {collection} (HTTP {status}).")


def import_documents(collection: str, docs: list[dict], action: str):
    if not docs:
        return
    status, body = typesense_request(
        "POST", f"/collections/{collection}/documents/import?action={action}",
        "\n".join(json.dumps(doc) for doc in docs).encode(), "text/plain",
    )
    if status != 200:
        raise RuntimeError(f"Typesense import failed for {collection} (HTTP {status}).")
    responses = [json.loads(line) for line in body.splitlines() if line.strip()]
    successes = sum(result.get("success") is True for result in responses)
    if len(responses) != len(docs) or successes != len(docs):
        errors = [str(result.get("error", "unknown error")) for result in responses if not result.get("success")]
        raise RuntimeError(f"Typesense imported {successes}/{len(docs)} documents into {collection}: {errors[:3]}")
    print(f"Typesense imported {successes} documents into {collection}.")


def load_documents(csv_path: str, source_version: str) -> list[dict]:
    docs = []
    with open(csv_path, newline="", encoding="utf-8") as stream:
        for row in csv.DictReader(stream):
            category, osm_tag = categorize(
                row["amenity"], row["shop"], row["tourism"], row.get("leisure", ""), row.get("aeroway", ""),
            )
            doc = {
                "id": row["id"], "name": row["name"], "category": category, "osm_tag": osm_tag,
                "source": "osm", "source_license": "ODbL-1.0", "source_version": source_version,
                "location": [float(row["lat"]), float(row["lon"])],
            }
            for field in ("hours", "locality", "district"):
                if row.get(field):
                    doc[field] = row[field]
            aliases = list(dict.fromkeys(
                alias.strip() for alias in row.get("aliases", "").split(";")
                if alias.strip() and alias.strip() != row["name"]
            ))
            if aliases:
                doc["aliases"] = aliases
            docs.append(doc)
    if not docs:
        raise ValueError("No OSM POIs were exported. Check that the import finished.")
    return docs


def lookup_id(poi_id: str) -> str:
    if not poi_id.startswith("area-"):
        return f"N{poi_id}"
    area_id = int(poi_id.removeprefix("area-"))
    return f"R{-area_id}" if area_id < 0 else f"W{area_id}"


def enrich_localities(docs: list[dict], base: str):
    # Address lookup resolves exact OSM identities. A containment join alone
    # misses offshore terminals and other POIs outside settlement polygons.
    deadline = time.monotonic() + 180
    while True:
        try:
            with urllib.request.urlopen(f"{base}/status?format=json", timeout=5) as response:
                if json.load(response).get("status") == 0:
                    break
        except (OSError, ValueError):
            pass
        if time.monotonic() >= deadline:
            raise RuntimeError("The candidate Nominatim service did not become ready for POI lookup.")
        time.sleep(3)

    missing = {lookup_id(doc["id"]): doc for doc in docs if not doc.get("locality")}
    ids = list(missing)
    updated = 0
    for offset in range(0, len(ids), 50):
        params = urlencode({"osm_ids": ",".join(ids[offset:offset + 50]), "format": "jsonv2", "addressdetails": "1"})
        with urllib.request.urlopen(f"{base}/lookup?{params}", timeout=20) as response:
            places = json.load(response)
        for place in places:
            doc = missing.get(f"{place['osm_type'][0].upper()}{place['osm_id']}")
            address = place.get("address") or {}
            if doc is None or address.get("country_code") != "bz":
                continue
            locality = next((address[key] for key in ("city", "town", "village", "municipality", "hamlet")
                             if address.get(key)), None)
            if locality:
                doc["locality"] = locality
                updated += 1
            if not doc.get("district") and address.get("state_district"):
                doc["district"] = address["state_district"]
    print(f"Resolved {updated} missing localities from the candidate Nominatim index.")


if __name__ == "__main__":
    if len(sys.argv) != 4:
        sys.exit("Usage: build_poi_index.py CSV_PATH STAGED_COLLECTION OSM_SOURCE_VERSION")
    csv_path, collection, source_version = sys.argv[1:]
    docs = load_documents(csv_path, source_version)
    if geocoder := os.environ.get("NOMINATIM_LOOKUP_URL"):
        enrich_localities(docs, geocoder.rstrip("/"))
    create_collection(collection)
    import_documents(collection, docs, "create")
