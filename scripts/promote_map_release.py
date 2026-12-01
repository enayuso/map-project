#!/usr/bin/env python3
"""Verify a map candidate, then change its public routes in one Caddy reload."""
import argparse
import os
from pathlib import Path
import re
import subprocess

from build_poi_index import staged_collection
from publish_poi_index import replay_and_publish
from verify_map_release import check_services, inputs

TEMPLATE = Path(__file__).resolve().parent.parent / "deploy/Caddyfile"


def render_edge(release_id: str, collection: str) -> str:
    if not re.fullmatch(r"[a-z0-9][a-z0-9-]{0,39}", release_id):
        raise ValueError("Invalid candidate ID.")
    collection = staged_collection(collection)
    return (TEMPLATE.read_text()
            .replace("{$MARTIN_UPSTREAM:belize-martin:3000}", f"martin-{release_id}:3000")
            .replace("{$VALHALLA_UPSTREAM:belize-valhalla:8002}", f"router-{release_id}:8002")
            .replace("{$NOMINATIM_UPSTREAM:belize-nominatim:8080}", f"geocoder-{release_id}:8080")
            .replace("{$POI_COLLECTION:pois_live}", collection))


def caddy(command: str, config: str):
    subprocess.run(
        ["docker", "exec", "-i", os.environ.get("CADDY_CONTAINER", "belize-edge"),
         "caddy", command, "--config", "-", "--adapter", "caddyfile"],
        input=config, text=True, check=True,
    )


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("release", type=Path)
    parser.add_argument("--tiles", required=True)
    parser.add_argument("--routing", required=True)
    parser.add_argument("--geocoder", required=True)
    parser.add_argument("--search", default="http://127.0.0.1:8108")
    args = parser.parse_args()
    manifest = inputs(args.release)
    collection = staged_collection((args.release / "indexed.env").read_text().strip())
    check_services(args.tiles, args.routing, args.geocoder, args.search, collection,
                   os.environ.get("BELIZEMAP_SEARCH_KEY") or os.environ.get("TYPESENSE_ADMIN_KEY"),
                   manifest["osm"]["timestamp"])
    config = render_edge(args.release.name, collection)
    caddy("validate", config)
    replay_and_publish(collection, apply_edge=lambda: caddy("reload", config))
    print(f"Map release {args.release.name} is active.")


if __name__ == "__main__":
    main()
