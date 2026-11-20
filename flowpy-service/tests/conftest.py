import math

import numpy as np
import pytest
from affine import Affine

from app import dem as demmod
from app import route
from app.dem import Grid

# A route 200 m long, east to west, on flat ground at 3,000 m. From 60 m
# north of it, the ground rises northward at 38 degrees: a south-facing
# slope above the route, about 265 m high in a 400 m margin. At alpha 23 an
# avalanche from its top runs about 285 m past the toe; at 40 it stops on
# the slope. Small, because Flow-Py is slow.
LON, LAT = -107.0, 38.9
SLOPE_DEG = 38.0
TOE_M = 60.0
BUFFER_M = 400.0


def route_line():
    crs = route.utm_crs(LON, LAT)
    x0, y0 = _utm(crs, LON, LAT)
    lon, lat = route.warp_transform(crs, route.WGS84, [x0 - 100, x0 + 100], [y0, y0])
    return [[lon[0], lat[0]], [lon[1], lat[1]]], (x0, y0)


def _utm(crs, lon, lat):
    x, y = route.warp_transform(route.WGS84, crs, [lon], [lat])
    return x[0], y[0]


def fake_reader(y_route):
    """A read_dem that builds the slope above instead of reading 3DEP."""

    def read(bounds, crs):
        west, south, east, north = bounds
        c = demmod.CELL_SIZE_M
        rows, cols = int(round((north - south) / c)), int(round((east - west) / c))
        y = north - (np.arange(rows) + 0.5) * c
        z = 3000 + np.clip(y - (y_route + TOE_M), 0, None) * math.tan(math.radians(SLOPE_DEG))
        dem = np.repeat(z[:, None], cols, axis=1).astype(np.float32)
        return Grid(dem=dem, transform=Affine(c, 0, west, 0, -c, north), crs=crs, cell_size=c, tiles=["fake"])

    return read


@pytest.fixture
def slope_above_route():
    line, (_, y0) = route_line()
    return line, fake_reader(y0)
