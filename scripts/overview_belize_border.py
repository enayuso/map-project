#!/usr/bin/env python3
"""Read the Belize boundary linework used by the overview map."""

import json
from pathlib import Path


if __name__ == "__main__":
    style_path = Path(__file__).resolve().parents[1] / "styles" / "basic.json"
    features = json.loads(style_path.read_text())["sources"]["regional-context"]["data"]["features"]
    segments = []
    for feature in features:
        properties = feature["properties"]
        if properties.get("belize") is not True or properties["kind"] not in (
            "international-boundary", "disputed-boundary",
        ):
            continue
        geometry = feature["geometry"]
        if geometry["type"] == "MultiLineString":
            segments.extend(geometry["coordinates"])
        elif geometry["type"] == "LineString":
            segments.append(geometry["coordinates"])

    print(json.dumps({"type": "MultiLineString", "coordinates": segments}, separators=(",", ":")))
