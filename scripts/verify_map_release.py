#!/usr/bin/env python3
"""Verify a prepared snapshot and exercise the exact candidate services."""
import argparse
import hashlib
import json
import math
import os
from pathlib import Path
import time
from urllib.parse import urlencode
from urllib.request import Request, urlopen

CITY = (17.4995, -88.1962)
FORT_GEORGE = (17.4975, -88.1839)
SAN_IGNACIO = (17.1560, -89.0670)
SAN_PEDRO = (17.9146, -87.9614)
REQUIRED_INPUTS = {"belize-latest.osm.pbf", "routing/belize-latest.osm.pbf", "places.geojson", "belize-boundary.geojson"}


REQUIRED_TILE_INPUTS = {
    "martin-config.yaml", "satellite/belize_satellite.mbtiles",
    "fonts/NotoSans-Regular.ttf", "fonts/NotoSans-Bold.ttf",
    "styles/basic.json", "styles/basic-dark.json", "styles/hybrid.json",
    "water.geojson", "build_display_lines.sql", "overview-boundary.json",
}


def tile_inputs(directory: Path, write: bool = False) -> None:
    manifest_path = directory / "checksums.json"
    paths = {str(path.relative_to(directory)) for path in directory.rglob("*")
             if path.is_file() and path != manifest_path}
    if not REQUIRED_TILE_INPUTS.issubset(paths):
        raise RuntimeError("Candidate is missing pinned tile assets. Build a fresh candidate.")
    actual = {}
    for name in sorted(paths):
        with (directory / name).open("rb") as stream:
            actual[name] = hashlib.file_digest(stream, "sha256").hexdigest()
    if write:
        manifest_path.write_text(json.dumps(actual, indent=2) + "\n")
    elif not manifest_path.is_file() or json.loads(manifest_path.read_text()) != actual:
        raise RuntimeError("Candidate tile assets differ from the pinned checksums.")
    print(f"Verified {len(actual)} pinned tile input files.")


def inputs(directory: Path):
    manifest = json.loads((directory / "manifest.json").read_text())
    if not REQUIRED_INPUTS.issubset(manifest["sha256"]):
        raise RuntimeError("Incomplete map source manifest.")
    for name in REQUIRED_INPUTS:
        with (directory / name).open("rb") as stream:
            digest = hashlib.file_digest(stream, "sha256").hexdigest()
        if digest != manifest["sha256"][name]:
            raise RuntimeError(f"Candidate file does not match its checksum: {name}")
    print(f"Verified source checksums for {manifest['osm']['timestamp']} / {manifest['overture']['release']}.")
    return manifest


def fetch(url, payload=None, headers=None):
    start = time.monotonic()
    request = Request(url, headers=headers or {})
    if payload is not None:
        request.data = json.dumps(payload).encode()
        request.add_header("Content-Type", "application/json")
    with urlopen(request, timeout=30) as response:
        data = response.read()
    return data, round(1000 * (time.monotonic() - start), 1)


def tile_at(lat, lon, zoom):
    size = 2 ** zoom
    col = int((lon + 180) / 360 * size)
    row = int((1 - math.asinh(math.tan(math.radians(lat))) / math.pi) / 2 * size)
    return f"{zoom}/{col}/{row}"


def check_services(tile_url, router_url, geocoder_url, search_url, collection, search_key, source_timestamp):
    style, _ = fetch(f"{tile_url}/style/basic")
    if json.loads(style).get("version") != 8:
        raise RuntimeError("Martin did not serve a MapLibre style.")
    _, _ = fetch(f"{tile_url}/font/Noto%20Sans%20Regular/0-255")
    samples = {}
    for layer in ("planet_osm_line", "planet_osm_polygon", "planet_osm_point"):
        tile, ms = fetch(f"{tile_url}/{layer}/{tile_at(*CITY, 14)}")
        if not tile:
            raise RuntimeError(f"The Belize City {layer} tile is empty.")
        samples[layer] = {"bytes": len(tile), "ms": ms}
    print(f"Tiles {samples}")

    addresses = {}
    for query, coordinates in (("Belize City", CITY), ("San Pedro, Belize", SAN_PEDRO), ("Punta Gorda, Belize", (16.098, -88.8))):
        params = urlencode({"q": query, "format": "jsonv2", "countrycodes": "bz", "limit": 8})
        raw, _ = fetch(f"{geocoder_url}/search?{params}")
        candidates = json.loads(raw)
        hit = next((item for item in candidates if abs(float(item["lat"]) - coordinates[0]) < 0.12 and
                    abs(float(item["lon"]) - coordinates[1]) < 0.12), None)
        if hit is None:
            raise RuntimeError(f"No geocoder result near the expected location for {query}.")
        addresses[query] = hit["display_name"]
    print(f"Addresses {addresses}")

    routes = {}
    for destination, mode, ferry in (
        (FORT_GEORGE, "pedestrian", False), (FORT_GEORGE, "bicycle", False),
        (SAN_IGNACIO, "auto", False), (SAN_PEDRO, "auto", True),
    ):
        raw, ms = fetch(f"{router_url}/route", {
            "locations": [{"lat": lat, "lon": lon} for lat, lon in (CITY, destination)], "costing": mode,
        })
        trip = json.loads(raw)["trip"]
        summary = trip["summary"]
        if not trip["legs"][0].get("maneuvers") or bool(summary.get("has_ferry")) != ferry:
            raise RuntimeError(f"Unexpected route to {destination} in {mode} mode.")
        if ferry and summary["length"] > 100:
            # The original graph detoured roughly 254 km via Corozal; the
            # corrected route in routing/README.md was roughly 57 km.
            raise RuntimeError("The Belize City to San Pedro route detours instead of using the direct ferry.")
        routes[f"{mode} {destination}"] = {"km": summary["length"], "seconds": summary["time"], "ms": ms, "ferry": ferry}
    print(f"Routes {routes}")

    if not search_key:
        raise RuntimeError("Set BELIZEMAP_SEARCH_KEY or TYPESENSE_ADMIN_KEY for the local search check.")
    params = urlencode({"q": "Caye Caulker Water Taxi", "query_by": "name,aliases,locality,district", "per_page": 7})
    results, ms = fetch(f"{search_url}/collections/{collection}/documents/search?{params}",
                        headers={"X-TYPESENSE-API-KEY": search_key})
    docs = [hit["document"] for hit in json.loads(results)["hits"]]
    if not docs or not any(doc.get("source_version") == source_timestamp for doc in docs):
        raise RuntimeError("No terminal search match from the expected OSM release.")
    terminals = {doc.get("locality") for doc in docs if doc["name"] == "Caye Caulker Water Taxi"}
    if not {"Caye Caulker Village", "San Pedro Town"}.issubset(terminals):
        raise RuntimeError("The two same-named terminals need distinct locality labels.")
    print(f"Search found both ferry terminals with locality labels in {ms} ms.")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--manifest", type=Path, required=True)
    parser.add_argument("--inputs-only", action="store_true")
    parser.add_argument("--tiles", default="http://127.0.0.1:3300")
    parser.add_argument("--routing", default="http://127.0.0.1:8302")
    parser.add_argument("--geocoder", default="http://127.0.0.1:8382")
    parser.add_argument("--search", default="http://127.0.0.1:8108")
    parser.add_argument("--collection")
    args = parser.parse_args()
    manifest = inputs(args.manifest)
    if args.inputs_only:
        return
    tile_inputs(args.manifest / "tiles")
    collection = args.collection or (args.manifest / "indexed.env").read_text().strip()
    check_services(args.tiles, args.routing, args.geocoder, args.search, collection,
                   os.environ.get("BELIZEMAP_SEARCH_KEY") or os.environ.get("TYPESENSE_ADMIN_KEY"),
                   manifest["osm"]["timestamp"])


if __name__ == "__main__":
    main()
