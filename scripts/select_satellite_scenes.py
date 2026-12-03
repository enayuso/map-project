#!/usr/bin/env python3
"""Select cloud-light Sentinel-2 scenes whose footprints fill the mosaic."""

import argparse
import json
import sys
from urllib.parse import urlencode, urlparse
from urllib.request import urlopen

from osgeo import ogr


SEARCH_URL = "https://earth-search.aws.element84.com/v1/search"
# Ignore footprint slivers smaller than about one square kilometre.
MIN_NEW_AREA = 0.0001


def scenes(bounds, dates, max_cloud):
    params = urlencode({
        "collections": "sentinel-2-l2a",
        "bbox": ",".join(map(str, bounds)),
        "datetime": dates,
        "query": json.dumps({"eo:cloud_cover": {"lt": max_cloud}}),
        "limit": 100,
    })
    url = f"{SEARCH_URL}?{params}"
    seen = set()
    while url:
        if url in seen:
            raise RuntimeError("Earth Search repeated a pagination link.")
        seen.add(url)
        with urlopen(url, timeout=60) as response:
            result = json.load(response)
        yield from result["features"]
        url = next((link["href"] for link in result["links"] if link["rel"] == "next"), None)


def select(items, area):
    # Scenes with the least cloud take priority and are warped last (on top).
    # A low-cloud sliver may cover only part of its MGRS square. Keep the
    # overlapping scenes that contribute real coverage, even in that square.
    ordered = sorted(items, key=lambda scene: (
        scene["properties"]["eo:cloud_cover"], scene["id"],
    ))
    remaining = area.Clone()
    selected = []
    for scene in ordered:
        href = scene.get("assets", {}).get("visual", {}).get("href")
        if not href or urlparse(href).scheme != "https" or not scene.get("geometry"):
            continue
        footprint = ogr.CreateGeometryFromJson(json.dumps(scene["geometry"]))
        if not footprint.IsValid():
            footprint = footprint.MakeValid()
        uncovered = remaining.Intersection(footprint)
        if uncovered.GetArea() < MIN_NEW_AREA:
            continue
        selected.append(href)
        remaining = remaining.Difference(footprint)
        if remaining.GetArea() < MIN_NEW_AREA:
            break
    return list(reversed(selected)), 1 - remaining.GetArea() / area.GetArea()


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("bounds", type=float, nargs=4, metavar="BOUND")
    parser.add_argument("dates")
    parser.add_argument("--max-cloud", type=float, required=True)
    args = parser.parse_args()
    west, south, east, north = args.bounds
    area = ogr.CreateGeometryFromWkt(
        f"POLYGON (({west} {south}, {east} {south}, {east} {north}, {west} {north}, {west} {south}))"
    )
    items = list(scenes(args.bounds, args.dates, args.max_cloud))
    selected, coverage = select(items, area)
    print(f"Selected {len(selected)} of {len(items)} scenes. "
          f"Catalogue footprints cover {coverage:.1%} of the requested area.", file=sys.stderr)
    if coverage < 0.98:
        raise RuntimeError("Scene footprints cover less than 98% of the requested area.")
    for href in selected:
        print(f"/vsicurl/{href}")


if __name__ == "__main__":
    main()
