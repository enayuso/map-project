#!/usr/bin/env python3
"""Reproject and feather overlapping true-colour scenes in priority order."""

import argparse
from math import ceil, floor
from pathlib import Path

import numpy as np
from osgeo import gdal, osr


PIXEL_METRES = 10.5
FEATHER_METRES = 1800
MASK_STRIDE = 16
BLOCK_SIZE = 512


def mercator_bounds(bounds):
    geographic = osr.SpatialReference()
    geographic.ImportFromEPSG(4326)
    geographic.SetAxisMappingStrategy(osr.OAMS_TRADITIONAL_GIS_ORDER)
    mercator = osr.SpatialReference()
    mercator.ImportFromEPSG(3857)
    transform = osr.CoordinateTransformation(geographic, mercator)
    west, south = transform.TransformPoint(*bounds[:2])[:2]
    east, north = transform.TransformPoint(*bounds[2:])[:2]
    return (floor(west / PIXEL_METRES), floor(south / PIXEL_METRES),
            ceil(east / PIXEL_METRES), ceil(north / PIXEL_METRES)), mercator


def aligned_scene(source, canvas, projection, name):
    projected = gdal.AutoCreateWarpedVRT(source, None, projection)
    origin_x, res_x, _, origin_y, _, res_y = projected.GetGeoTransform()
    west = max(canvas[0], floor(origin_x / PIXEL_METRES))
    south = max(canvas[1], floor((origin_y + projected.RasterYSize * res_y) / PIXEL_METRES))
    east = min(canvas[2], ceil((origin_x + projected.RasterXSize * res_x) / PIXEL_METRES))
    north = min(canvas[3], ceil(origin_y / PIXEL_METRES))
    projected = None
    if west >= east or south >= north:
        return None, None
    window = (west, south, east, north)
    scene = gdal.Warp(
        name, source, format="VRT", dstSRS=projection,
        outputBounds=tuple(value * PIXEL_METRES for value in window),
        width=east - west, height=north - south, resampleAlg="cubic",
        srcNodata="0 0 0", dstAlpha=True, warpMemoryLimit=96,
    )
    return scene, (west - canvas[0], canvas[3] - north)


def edge_weights(scene):
    # Compute distances on a small alpha mask. Read the RGB at native
    # resolution below so feathering does not blur either source image.
    width = ceil(scene.RasterXSize / MASK_STRIDE)
    height = ceil(scene.RasterYSize / MASK_STRIDE)
    alpha = scene.GetRasterBand(4).ReadAsArray(buf_xsize=width, buf_ysize=height)
    mask = gdal.GetDriverByName("MEM").Create("", width + 2, height + 2, 2, gdal.GDT_Float32)
    mask.GetRasterBand(1).WriteArray(np.pad(alpha > 0, 1).astype(np.uint8))
    distance = FEATHER_METRES / (MASK_STRIDE * PIXEL_METRES)
    gdal.ComputeProximity(mask.GetRasterBand(1), mask.GetRasterBand(2), [
        "VALUES=0", f"MAXDIST={distance}", f"NODATA={distance}",
    ])
    return np.clip(mask.GetRasterBand(2).ReadAsArray()[1:-1, 1:-1] / distance, 0, 1)


def interpolate_weights(weights, x, y, width, height, scene_width, scene_height):
    # Use scene-wide coordinates so interpolation stays continuous between
    # blocks, including when the scene width is not a multiple of the stride.
    cols = np.clip((np.arange(x, x + width) + 0.5) * weights.shape[1] / scene_width - 0.5,
                   0, weights.shape[1] - 1)
    rows = np.clip((np.arange(y, y + height) + 0.5) * weights.shape[0] / scene_height - 0.5,
                   0, weights.shape[0] - 1)
    c0, r0 = cols.astype(int), rows.astype(int)
    c1, r1 = np.minimum(c0 + 1, weights.shape[1] - 1), np.minimum(r0 + 1, weights.shape[0] - 1)
    dx, dy = (cols - c0).astype(np.float32)[None, :], (rows - r0).astype(np.float32)[:, None]
    top = weights[np.ix_(r0, c0)] * (1 - dx) + weights[np.ix_(r0, c1)] * dx
    bottom = weights[np.ix_(r1, c0)] * (1 - dx) + weights[np.ix_(r1, c1)] * dx
    linear = top * (1 - dy) + bottom * dy
    return linear * linear * (3 - 2 * linear)


def blend_pixels(base, scene, weights):
    valid = scene[3] > 0
    coverage = np.where(valid & (base[3] == 0), 1, weights) * valid
    base[:3] = np.rint(base[:3] + (scene[:3].astype(np.float32) - base[:3]) * coverage).astype(np.uint8)
    base[3] = np.maximum(base[3], scene[3])
    return base


def paint(output, scene, offset, first):
    scene_width, scene_height = scene.RasterXSize, scene.RasterYSize
    weights = edge_weights(scene) if not first else None
    for y in range(0, scene_height, BLOCK_SIZE):
        height = min(BLOCK_SIZE, scene_height - y)
        for x in range(0, scene_width, BLOCK_SIZE):
            width = min(BLOCK_SIZE, scene_width - x)
            rgba = scene.ReadAsArray(x, y, width, height)
            if not np.any(rgba[3]):
                continue
            dst_x, dst_y = x + offset[0], y + offset[1]
            if weights is not None:
                base = output.ReadAsArray(dst_x, dst_y, width, height)
                if np.any(base[3]):
                    alpha = interpolate_weights(weights, x, y, width, height, scene_width, scene_height)
                    rgba = blend_pixels(base, rgba, alpha)
            for band_index, values in enumerate(rgba, 1):
                output.GetRasterBand(band_index).WriteArray(values, dst_x, dst_y)


def main():
    gdal.UseExceptions()
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("scenes", type=Path, help="GDAL scene paths, lowest priority first")
    parser.add_argument("output", type=Path)
    parser.add_argument("bounds", nargs=4, type=float, metavar="BOUND")
    args = parser.parse_args()
    canvas, mercator = mercator_bounds(args.bounds)
    west, south, east, north = canvas
    paths = args.scenes.read_text().splitlines()
    if not paths:
        parser.error("No source scenes were selected.")

    output = gdal.GetDriverByName("GTiff").Create(
        str(args.output), east - west, north - south, 4, gdal.GDT_Byte,
        options=["TILED=YES", "COMPRESS=DEFLATE", "PREDICTOR=2", "BIGTIFF=YES",
                 "SPARSE_OK=TRUE", "PHOTOMETRIC=RGB", "ALPHA=YES"],
    )
    output.SetSpatialRef(mercator)
    output.SetGeoTransform((west * PIXEL_METRES, PIXEL_METRES, 0, north * PIXEL_METRES, 0, -PIXEL_METRES))
    vrt = "/vsimem/belize-satellite-scene.vrt"
    for count, path in enumerate(paths, 1):
        print(f"Blending scene {count}/{len(paths)}", flush=True)
        source = gdal.Open(path)
        scene, offset = aligned_scene(source, canvas, mercator.ExportToWkt(), vrt)
        if scene is not None:
            paint(output, scene, offset, first=(count == 1))
            scene = None
            gdal.Unlink(vrt)
        source = None
    output = None


if __name__ == "__main__":
    main()
