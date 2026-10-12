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
import pathlib
import sys

DEV = "http://127.0.0.1:3000"


def main() -> int:
    if len(sys.argv) != 2 or not sys.argv[1].startswith(("http://", "https://")):
        print(__doc__)
        return 2
    target = sys.argv[1].rstrip("/")
    new_base = DEV if target == DEV else f"{target}/martin"
    root = pathlib.Path(__file__).resolve().parent.parent
    changed = 0
    for folder in ("styles", "mobile/src/styles"):
        for path in sorted((root / folder).glob("*.json")):
            text = path.read_text()
            # Whatever origin is currently in the file (dev or a previous render).
            for old in {DEV} | {m for m in _origins(text)}:
                text = text.replace(old, new_base)
            path.write_text(text)
            changed += 1
    print(f"Rewrote {changed} style files to {new_base}")
    return 0


def _origins(text: str):
    import re

    return set(re.findall(r"https?://[^\"/]+(?:/martin)?(?=/(?:font|planet_osm|water_polygons|satellite))", text))


if __name__ == "__main__":
    sys.exit(main())
