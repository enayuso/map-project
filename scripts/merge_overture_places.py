#!/usr/bin/env python3
"""Add licensed Overture Places records to a staged Belize search collection."""
import argparse
from difflib import SequenceMatcher
import json
import math
from pathlib import Path
import sys

from shapely import STRtree
from shapely.geometry import Point, box, shape

from build_poi_index import import_documents, staged_collection, typesense_request

# Below this, Overture's own confidence score (its estimate of how reliable
# this record's conflation/geocoding is) is judged too unreliable to trust —
# checked the real distribution first (median 0.71 among in-Belize, named
# records) rather than guessing a threshold; 0.5 keeps 80% of them.
MIN_CONFIDENCE = 0.5

# How close (and how similar the name) counts as "this is already in our
# OSM-sourced data, don't add it again". Belize-scale POI density means a
# 100m radius rarely nets more than a handful of nearby candidates to check.
# Keep distinct known categories when the names only partially match.
DEDUP_RADIUS_KM = 0.1
NAME_SIMILARITY_THRESHOLD = 0.6

# Overture's own primary-category taxonomy runs to ~700 distinct values
# globally. Mapped here onto this project's fixed ~18-category enum (the
# same one build_poi_index.py's AMENITY_MAP/SHOP_MAP/TOURISM_MAP populate),
# covering every category that actually showed up with real frequency in a
# live Belize download (the top ~90 values, 75% of all in-Belize/named/
# confident candidates) — not a guess at Overture's full taxonomy. Anything
# not listed here still gets imported, just filed under "other" with the
# original Overture category preserved in osm_tag for traceability, same
# principle as build_poi_index.py's own AMENITY_MAP/SHOP_MAP/TOURISM_MAP.
CATEGORY_MAP = {
    "restaurant": "restaurant", "fast_food_restaurant": "restaurant",
    "bar_and_grill_restaurant": "restaurant", "caribbean_restaurant": "restaurant",
    "mexican_restaurant": "restaurant", "seafood_restaurant": "restaurant",
    "pizza_restaurant": "restaurant", "chinese_restaurant": "restaurant",
    "ice_cream_shop": "restaurant", "food_truck": "restaurant",
    "cafe": "cafe", "coffee_shop": "cafe",
    "bar": "bar", "lounge": "bar", "dance_club": "bar",
    "bank_credit_union": "bank_atm",
    "pharmacy": "pharmacy",
    "hospital": "healthcare", "dentist": "healthcare", "health_clinic": "healthcare",
    "school": "school", "high_school": "school", "elementary_school": "school",
    "college_university": "school", "education": "school",
    "gas_station": "fuel",
    "car_rental_agency": "transport", "airport": "transport",
    "transportation": "transport",
    "church_cathedral": "worship", "religious_organization": "worship",
    "catholic_church": "worship",
    "central_government_office": "government", "police_station": "government",
    "public_service_and_government": "government",
    "library": "library", "gym": "fitness", "fitness_center": "fitness",
    "grocery_store": "grocery", "convenience_store": "grocery",
    "bakery": "grocery", "butcher_shop": "grocery",
    "scuba_diving_center": "dive_watersports",
    "beauty_salon": "shop", "barber": "shop", "spas": "shop",
    "clothing_store": "shop", "womens_clothing_store": "shop",
    "hardware_store": "shop", "shopping": "shop", "shopping_center": "shop",
    "flowers_and_gifts_shop": "shop", "car_dealer": "shop",
    "automotive_repair": "shop", "auto_parts_and_supply_store": "shop",
    "electronics": "shop", "furniture_store": "shop",
    "mobile_phone_store": "shop", "nursery_and_gardening": "shop",
    "boutique": "shop", "car_wash": "shop", "laundromat": "shop",
    "tattoo_and_piercing": "shop", "construction_services": "shop",
    "jewelry_store": "shop", "pawn_shop": "shop",
    "printing_services": "shop", "travel_services": "shop",
    "hotel": "hotel_lodging", "resort": "hotel_lodging", "lodge": "hotel_lodging",
    "holiday_rental_home": "hotel_lodging", "accommodation": "hotel_lodging",
    "bed_and_breakfast": "hotel_lodging", "hostel": "hotel_lodging",
    "tours": "attraction", "landmark_and_historical_building": "attraction",
    "park": "attraction", "beach": "attraction", "mountain": "attraction",
    "arts_and_entertainment": "attraction", "wildlife_sanctuary": "attraction",
    "art_gallery": "attraction", "national_park": "attraction", "museum": "attraction",
}


# Misplaced duplicate by Swing Bridge. OSM way 130793100 is the cathedral
# next to the House of Culture identified in the Belize Tourism Board guide.
# https://belizetourismboard.org/wp-content/uploads/2022/08/BTB_WEB_TRAVELGUIDE-ENGLISH1.pdf
REVIEWED_EXCLUSIONS = {"bfd8be70-34d8-4b7c-b4c7-1e92aaa25a82"}


def osm_documents(collection: str) -> list[dict]:
    status, body = typesense_request(
        "GET", f"/collections/{collection}/documents/export?filter_by=source%3A%3Dosm&include_fields=name,location,category",
    )
    if status != 200:
        raise RuntimeError(f"OSM export from {collection} failed (HTTP {status}).")
    docs = [json.loads(line) for line in body.splitlines() if line.strip()]
    if not docs:
        raise RuntimeError(f"Stage OSM data in {collection} before enriching it.")
    return docs


def haversine_km(lat: float, lon: float, other_lat: float, other_lon: float) -> float:
    dlat = math.radians(other_lat - lat)
    dlon = math.radians(other_lon - lon)
    a = math.sin(dlat / 2) ** 2 + math.cos(math.radians(lat)) * math.cos(math.radians(other_lat)) * math.sin(dlon / 2) ** 2
    return 12742.0 * math.asin(math.sqrt(a))


def overture_documents(places: list[dict], boundary, osm: list[dict], release: str) -> list[dict]:
    tree = STRtree([Point(doc["location"][1], doc["location"][0]) for doc in osm])
    docs = []
    for feature in places:
        props = feature["properties"]
        place_id = feature.get("id") or props.get("id")
        if not place_id or place_id in REVIEWED_EXCLUSIONS:
            continue
        names = props.get("names") or {}
        name = names.get("primary")
        if not name or (props.get("confidence") or 0) < MIN_CONFIDENCE:
            continue
        lon, lat = feature["geometry"]["coordinates"]
        if not boundary.covers(Point(lon, lat)):
            continue
        taxonomy = props.get("taxonomy") or props.get("categories") or {}
        source_category = taxonomy.get("primary") or props.get("basic_category") or "unknown"
        category = CATEGORY_MAP.get(source_category, "other")
        normalized_name = name.casefold()
        dlat = DEDUP_RADIUS_KM / 111.19
        dlon = dlat / math.cos(math.radians(lat))
        matches = (osm[index] for index in tree.query(box(lon-dlon, lat-dlat, lon+dlon, lat+dlat)))
        if any(haversine_km(lat, lon, *doc["location"]) <= DEDUP_RADIUS_KM and
               (normalized_name == doc["name"].casefold() or (
                   (category == doc["category"] or "other" in (category, doc["category"])) and
                   SequenceMatcher(None, normalized_name, doc["name"].casefold()).ratio() >= NAME_SIMILARITY_THRESHOLD
               ))
               for doc in matches):
            continue

        addresses = props.get("addresses") or []
        address = next((item for item in addresses if item.get("country") == "BZ"), {})
        sources = props.get("sources") or []
        license_names = sorted({entry["license"] for entry in sources if entry.get("license")})
        aliases = sorted({value for value in (names.get("common") or {}).values()
                          if isinstance(value, str) and value != name})
        doc = {
            "id": place_id, "name": name,
            "category": category, "osm_tag": f"overture_category={source_category}",
            "source": "overture", "source_version": release, "source_details": json.dumps(sources),
            "location": [lat, lon],
        }
        if license_names:
            doc["source_license"] = ", ".join(license_names)
        if aliases:
            doc["aliases"] = aliases
        if address.get("locality"):
            doc["locality"] = address["locality"]
        docs.append(doc)
    return docs


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("collection", type=staged_collection)
    parser.add_argument("places", type=Path)
    parser.add_argument("release")
    parser.add_argument("boundary", type=Path)
    args = parser.parse_args()
    boundary = shape(json.loads(args.boundary.read_text())["features"][0]["geometry"])
    places = json.loads(args.places.read_text())["features"]
    docs = overture_documents(places, boundary, osm_documents(args.collection), args.release)
    print(f"Selected {len(docs)} supplementary documents from {len(places)} Overture features.", file=sys.stderr)
    import_documents(args.collection, docs, "upsert")


if __name__ == "__main__":
    main()
