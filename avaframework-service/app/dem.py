"""The elevation window around a route, from USGS 3DEP.

3DEP's 1/3 arc-second (about 10 m) seamless DEM is published as one
Cloud-Optimized GeoTIFF per 1 x 1 degree tile on a public bucket, named for
its north-west corner (n39w108 covers 38 to 39 N, 108 to 107 W), in NAD83
geographic coordinates. GDAL reads only the blocks a window needs, by HTTP
range requests, so a run reads a few megabytes, not the 400 MB tile.

The window is warped onto a square-celled grid in the route's UTM zone,
which Flow-Py needs (it takes one cell size, in metres).
"""

from __future__ import annotations

import math
import os
from dataclasses import dataclass

import numpy as np
import rasterio
from affine import Affine
from rasterio.crs import CRS
from rasterio.errors import RasterioIOError
from rasterio.warp import Resampling, reproject
from rasterio.warp import transform as warp_transform

# from .route import WGS84
WGS84 = CRS.from_epsg(4326)

DEM_URL = os.environ.get(
    "DEM_URL_TEMPLATE",
    "https://prd-tnm.s3.amazonaws.com/StagedProducts/Elevation/13/TIFF/current/{name}/USGS_13_{name}.tif",
)
DEM_SOURCE = "USGS 3DEP 1/3 arc-second DEM"

CELL_SIZE_M = 10.0
NODATA = -9999.0

# The largest window a run takes: 20 x 20 km, 4 million cells. A day's tour
# with its 1.5 km margin fits several times over.
MAX_WINDOW_M2 = 20_000 * 20_000


class TooLargeError(ValueError):
    pass


class NoElevationError(ValueError):
    """No 3DEP tile covers the window (outside the US), or the window is
    mostly empty."""


@dataclass
class Grid:
    dem: np.ndarray  # float32, NODATA where there's none
    transform: Affine
    crs: CRS
    cell_size: float
    tiles: list[str]

    def rowcol(self, x: np.ndarray, y: np.ndarray):
        inv = ~self.transform
        col, row = inv @ (x, y)
        return np.floor(row).astype(int), np.floor(col).astype(int)


def window(x: np.ndarray, y: np.ndarray, buffer_m: float):
    """The route's bounding box plus buffer_m, snapped to the cell size."""
    c = CELL_SIZE_M
    west = math.floor((x.min() - buffer_m) / c) * c
    south = math.floor((y.min() - buffer_m) / c) * c
    east = math.ceil((x.max() + buffer_m) / c) * c
    north = math.ceil((y.max() + buffer_m) / c) * c
    if (east - west) * (north - south) > MAX_WINDOW_M2:
        raise TooLargeError("the route and its margin cover more than 400 square kilometres")
    return west, south, east, north


def tile_names(bounds_ll):
    """The 3DEP tiles under a lon/lat box."""
    w, s, e, n = bounds_ll
    names = []
    for lat in range(math.floor(s), math.floor(n) + 1):
        for lon in range(math.floor(w), math.floor(e) + 1):
            ns = f"n{lat + 1:02d}" if lat + 1 >= 0 else f"s{-(lat + 1):02d}"
            ew = f"w{-lon:03d}" if lon < 0 else f"e{lon:03d}"
            names.append(ns + ew)
    return names


def read(bounds, crs: CRS) -> Grid:
    west, south, east, north = bounds
    c = CELL_SIZE_M
    cols = int(round((east - west) / c))
    rows = int(round((north - south) / c))
    transform = Affine(c, 0, west, 0, -c, north)
    dem = np.full((rows, cols), NODATA, dtype=np.float32)
    # Why does it seem like we tranform from WGS84 to CRS then back to WGS84
    lon, lat = warp_transform(crs, WGS84, [west, east, west, east], [south, south, north, north])
    names = tile_names((min(lon), min(lat), max(lon), max(lat)))
    found = []
    for name in names:
        try:
            src = rasterio.open(DEM_URL.format(name=name))
        except RasterioIOError:
            # No tile there: open ocean, or outside 3DEP's coverage.
            continue
        with src:
            reproject(
                source=rasterio.band(src, 1),
                destination=dem,
                src_nodata=src.nodata,
                dst_transform=transform,
                dst_crs=crs,
                dst_nodata=NODATA,
                init_dest_nodata=False,
                resampling=Resampling.bilinear,
            )
        found.append(name)

    if not found or np.mean(dem == NODATA) > 0.5:
        raise NoElevationError("no 3DEP elevation data covers this route")
    return Grid(dem=dem, transform=transform, crs=crs, cell_size=c, tiles=found)
