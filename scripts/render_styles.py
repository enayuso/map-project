#!/usr/bin/env python3
"""
Rewrites the dev origin (http://127.0.0.1:3000) in the map style JSONs to a
public origin, for deployment (see deploy/README.md):

    python3 scripts/render_styles.py https://api.example.com

The public Caddy edge serves Martin under /martin, so tile, glyph and sprite
URLs become https://api.example.com/martin/... Writes in place to styles/ and
mobile/src/styles/ (both are checked in with the dev origin; re-run with
http://127.0.0.1:3000 to go back).
"""
import argparse
import pathlib
import sys

DEV = "http://127.0.0.1:3000"


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("origin")
    parser.add_argument("--output-dir", type=pathlib.Path)
    args = parser.parse_args()
    if not args.origin.startswith(("http://", "https://")):
        parser.error("Expected an HTTP(S) origin.")
    target = args.origin.rstrip("/")
    new_base = DEV if target == DEV else f"{target}/martin"
    root = pathlib.Path(__file__).resolve().parent.parent
    changed = 0
    folders = ("styles",) if args.output_dir else ("styles", "mobile/src/styles")
    if args.output_dir:
        args.output_dir.mkdir(parents=True, exist_ok=True)
    for folder in folders:
        for name in ("basic.json", "basic-dark.json", "hybrid.json"):
            path = root / folder / name
            text = path.read_text()
            # Whatever origin is currently in the file (dev or a previous render).
            for old in {DEV} | {m for m in _origins(text)}:
                text = text.replace(old, new_base)
            output = args.output_dir / path.name if args.output_dir else path
            output.write_text(text)
            changed += 1
    print(f"Rewrote {changed} style files to {new_base}")
    return 0


def _origins(text: str):
    import re

    return set(re.findall(r"https?://[^\"/]+(?:/martin)?(?=/(?:font|planet_osm|water_polygons|satellite))", text))


if __name__ == "__main__":
    sys.exit(main())
