#!/usr/bin/env python3
"""Download and validate source inputs in a new, versioned Belize map release."""
import argparse
from datetime import datetime, timezone
import hashlib
import json
from pathlib import Path
import re
import shutil
import subprocess
import sys
import tempfile
from urllib.request import urlopen

import osmium
from shapely.geometry import shape

from patch_ferry_connectors import patch_ferries

OSM_URL = "https://download.geofabrik.de/central-america/belize-latest.osm.pbf"
BOUNDARY_URL = (
    "https://media.githubusercontent.com/media/wmgeolab/geoBoundaries/9469f09/"
    "releaseData/gbOpen/BLZ/ADM0/geoBoundaries-BLZ-ADM0.geojson"
)
BOUNDARY_SHA256 = "28c4db1b42b3430600b2692ccf0ebe90dceeb8704a759c6611de3f6c03ffc7af"
BBOX = "-89.35,15.75,-86.75,18.6"
ROOT = Path(__file__).resolve().parent.parent


def download(url: str, path: Path):
    with urlopen(url, timeout=60) as response, path.open("wb") as stream:
        shutil.copyfileobj(response, stream)


def checksum(path: Path) -> str:
    with path.open("rb") as stream:
        return hashlib.file_digest(stream, "sha256").hexdigest()


def prepare(release: str, destination: Path) -> None:
    if not re.fullmatch(r"\d{4}-\d{2}-\d{2}\.\d+", release):
        raise ValueError("Specify the Overture Places release as YYYY-MM-DD.N.")
    destination = destination.resolve()
    if destination.exists():
        raise FileExistsError(f"Release already exists: {destination}")
    destination.parent.mkdir(parents=True, exist_ok=True)

    with tempfile.TemporaryDirectory(dir=destination.parent, prefix=".building-") as temporary:
        stage = Path(temporary) / "release"
        stage.mkdir()
        raw = stage / "belize-latest.osm.pbf"
        download(OSM_URL, raw)
        with osmium.io.Reader(str(raw)) as reader:
            source_timestamp = reader.header().get("osmosis_replication_timestamp")
        if not source_timestamp:
            raise RuntimeError("The extract has no OSM replication timestamp.")
        # Patch a separate input for the routing graph. If the terminals have
        # changed upstream, inspect the geometry before publishing a new graph.
        routed = stage / "routing" / raw.name
        patch_ferries(str(raw), str(routed))

        places = stage / "places.geojson"
        subprocess.run([
            sys.executable, "-m", "overturemaps", "download", "--bbox=" + BBOX,
            "-f", "geojson", "-t", "place", "-r", release,
            "--connect_timeout", "30", "--request_timeout", "90", "-o", str(places),
        ], check=True)
        places.with_suffix(".geojson.state").unlink(missing_ok=True)
        collection = json.loads(places.read_text())
        if collection.get("type") != "FeatureCollection" or not collection.get("features"):
            raise RuntimeError("The pinned Overture release returned no Belize-area features.")

        boundary = stage / "belize-boundary.geojson"
        download(BOUNDARY_URL, boundary)
        if checksum(boundary) != BOUNDARY_SHA256:
            raise RuntimeError("The pinned geoBoundaries download did not match its published digest.")
        geometry = shape(json.loads(boundary.read_text())["features"][0]["geometry"])
        if not geometry.is_valid or not geometry.area:
            raise RuntimeError("The Belize boundary is invalid.")

        manifest = {
            "prepared_at": datetime.now(timezone.utc).isoformat(),
            "osm": {"timestamp": source_timestamp, "url": OSM_URL, "license": "ODbL-1.0"},
            "overture": {"release": release, "features_in_bbox": len(collection["features"]),
                         "license": "https://docs.overturemaps.org/attribution/"},
            "boundary": {"url": BOUNDARY_URL, "license": "CC-BY-4.0"},
            "sha256": {str(path.relative_to(stage)): checksum(path) for path in (raw, routed, places, boundary)},
        }
        (stage / "manifest.json").write_text(json.dumps(manifest, indent=2) + "\n")
        stage.rename(destination)
        print(f"Prepared {destination} from OSM {source_timestamp} and Overture {release}.")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("overture_release")
    parser.add_argument("destination", type=Path, help=f"New directory, e.g. {ROOT / 'data/releases/pilot'}")
    args = parser.parse_args()
    prepare(args.overture_release, args.destination)


if __name__ == "__main__":
    main()
