#!/usr/bin/env python3
"""Compare matched MapLibre vector requests against a composite or archive."""
import argparse
from concurrent.futures import ThreadPoolExecutor
from itertools import product
from statistics import median
from threading import Lock
import time

from verify_map_release import fetch, tile_at

LAYERS = ("planet_osm_line", "planet_osm_polygon", "planet_osm_point", "water_polygons")
SAMPLES = {
    "Belize City": (17.4995, -88.1962),
    "San Pedro": (17.9146, -87.9614),
    "San Ignacio": (17.156, -89.067),
    "Punta Gorda": (16.098, -88.8),
}


class SharedLink:
    """Pace actual response payloads through one shared application-layer link."""

    def __init__(self, latency_ms, rate_kbps):
        self.latency = latency_ms / 1000
        self.bytes_per_second = rate_kbps * 1000 / 8
        self.available_at = 0
        self.lock = Lock()

    def fetch(self, url):
        if self.latency:
            time.sleep(self.latency)
        payload = fetch(url, headers={"Accept-Encoding": "gzip"})[0]
        if self.bytes_per_second:
            for start in range(0, len(payload), 8192):
                chunk = min(8192, len(payload) - start)
                with self.lock:
                    now = time.monotonic()
                    self.available_at = max(now, self.available_at) + chunk / self.bytes_per_second
                    deadline = self.available_at
                time.sleep(max(0, deadline - time.monotonic()))
        return payload


def viewport(center, radius):
    zoom, x, y = map(int, center.split("/"))
    offsets = range(-radius, radius + 1)
    for dx, dy in sorted(product(offsets, repeat=2), key=lambda offset: sum(n * n for n in offset)):
        if 0 <= x + dx < 2**zoom and 0 <= y + dy < 2**zoom:
            yield f"{zoom}/{x + dx}/{y + dy}"


def trial(executor, urls, latency_ms, rate_kbps):
    link = SharedLink(latency_ms, rate_kbps)
    start = time.monotonic()
    bodies = list(executor.map(link.fetch, urls))
    return (time.monotonic() - start) * 1000, sum(map(len, bodies))


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--tiles", required=True)
    parser.add_argument("--archive", help="Martin source URL for a prebuilt archive containing the same layers")
    parser.add_argument("--zoom", type=int, default=14)
    parser.add_argument("--runs", type=int, default=7)
    parser.add_argument("--radius", type=int, default=0, help="Visible tile radius. Set 1 for a 3×3 viewport.")
    parser.add_argument("--parallelism", type=int, default=len(LAYERS), help="Maximum concurrent requests.")
    parser.add_argument("--latency-ms", type=float, default=0, help="Delay added to each request.")
    parser.add_argument("--rate-kbps", type=float, default=0, help="Aggregate response payload throughput. Zero is unlimited.")
    args = parser.parse_args()
    if args.runs < 1 or args.parallelism < 1:
        parser.error("--runs and --parallelism must be at least one")
    if min(args.radius, args.zoom, args.latency_ms, args.rate_kbps) < 0:
        parser.error("radius, zoom, latency and rate must be nonnegative")
    tile_service = args.tiles.rstrip("/")
    groups = {"4 parallel sources": [f"{tile_service}/{layer}" for layer in LAYERS],
              "1 live composite": [f"{tile_service}/{','.join(LAYERS)}"]}
    if args.archive:
        groups["1 prebuilt archive"] = [args.archive.rstrip("/")]
    print(f"{args.latency_ms:g} ms per request, {args.rate_kbps:g} kbps shared (0 = unlimited), "
          f"{args.parallelism} concurrent requests, {args.runs} runs", flush=True)
    with ThreadPoolExecutor(max_workers=args.parallelism) as executor:
        for name, coordinate in SAMPLES.items():
            tiles = list(viewport(tile_at(*coordinate, args.zoom), args.radius))
            requests = {group: [f"{base}/{tile}" for tile in tiles for base in bases] for group, bases in groups.items()}
            for urls in requests.values():
                trial(executor, urls, 0, 0)
            runs_by_group = {group: [] for group in groups}
            order = list(groups)
            for sample in range(args.runs):
                start = sample % len(order)
                for group in order[start:] + order[:start]:
                    runs_by_group[group].append(trial(executor, requests[group], args.latency_ms, args.rate_kbps))
            for group, runs in runs_by_group.items():
                print(f"{name:14} z{args.zoom} {group:19} "
                      f"{len(requests[group]):2} requests {median(ms for ms, _ in runs):7.1f} ms "
                      f"{int(median(size for _, size in runs)):7} compressed bytes", flush=True)


if __name__ == "__main__":
    main()
