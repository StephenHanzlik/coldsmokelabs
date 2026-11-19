"""The route: its lines in a local UTM grid, densified, with distances.

Distances run along the lines in the order given, with no distance across a
gap between lines, as the browser's route profile measures them
(frontend/src/api/routeFile.ts) and as the backend's routeSamples does. They
are haversine distances on the same radius, so a stretch's from_m and to_m
land on the profile.
"""

from __future__ import annotations

import math
from dataclasses import dataclass

import numpy as np
from rasterio.crs import CRS
from rasterio.warp import transform as warp_transform

WGS84 = CRS.from_epsg(4326)

# The browser's haversine radius (frontend/src/api/routeFile.ts).
EARTH_RADIUS_M = 6_371_008.8

# A sample every this many metres along the route: half a DEM cell, so no
# cell the route crosses is skipped.
SAMPLE_STEP_M = 5.0


class RouteError(ValueError):
    """The route can't be used: no lines, or positions out of range."""


def utm_crs(lon: float, lat: float) -> CRS:
    """The WGS 84 UTM zone around a point, north or south."""
    zone = min(60, max(1, int(math.floor((lon + 180) / 6)) + 1))
    return CRS.from_epsg((32600 if lat >= 0 else 32700) + zone)


def haversine_m(lon1, lat1, lon2, lat2):
    rad = math.pi / 180
    dlat = (lat2 - lat1) * rad
    dlon = (lon2 - lon1) * rad
    h = np.sin(dlat / 2) ** 2 + np.cos(lat1 * rad) * np.cos(lat2 * rad) * np.sin(dlon / 2) ** 2
    return 2 * EARTH_RADIUS_M * np.arcsin(np.minimum(1, np.sqrt(h)))


@dataclass
class Samples:
    """Points along the route, every SAMPLE_STEP_M or closer."""

    x: np.ndarray  # UTM easting
    y: np.ndarray  # UTM northing
    lon: np.ndarray
    lat: np.ndarray
    dist_m: np.ndarray  # along the route, haversine
    # The index of the first sample of each line after the first: a stretch
    # never runs across one.
    line_starts: list[int]

    @property
    def length_m(self) -> float:
        return float(self.dist_m[-1]) if len(self.dist_m) else 0.0


def check_lines(lines) -> list[np.ndarray]:
    """Each line as an (n, 2) array of lon, lat. Elevations are dropped: the
    DEM gives the ground."""
    out = []
    for line in lines or []:
        pts = np.asarray([p[:2] for p in line], dtype=float)
        if pts.ndim != 2 or len(pts) < 2:
            continue
        if not np.all(np.isfinite(pts)):
            raise RouteError("positions must be numbers")
        if np.any(np.abs(pts[:, 0]) > 180) or np.any(np.abs(pts[:, 1]) > 90):
            raise RouteError("positions must be longitude, latitude")
        out.append(pts)
    if not out:
        raise RouteError("the route needs at least one line of two positions")
    return out


def sample(lines: list[np.ndarray], crs: CRS) -> Samples:
    xs, ys, starts = [], [], []
    for pts in lines:
        x, y = warp_transform(WGS84, crs, pts[:, 0].tolist(), pts[:, 1].tolist())
        x, y = np.asarray(x), np.asarray(y)
        if xs:
            starts.append(sum(len(a) for a in xs))
        dx, dy = [x[0]], [y[0]]
        for i in range(1, len(x)):
            seg = math.hypot(x[i] - x[i - 1], y[i] - y[i - 1])
            n = max(1, int(math.ceil(seg / SAMPLE_STEP_M)))
            t = np.arange(1, n + 1) / n
            dx.extend(x[i - 1] + (x[i] - x[i - 1]) * t)
            dy.extend(y[i - 1] + (y[i] - y[i - 1]) * t)
        xs.append(np.asarray(dx))
        ys.append(np.asarray(dy))
    x = np.concatenate(xs)
    y = np.concatenate(ys)
    lon, lat = warp_transform(crs, WGS84, x.tolist(), y.tolist())
    lon, lat = np.asarray(lon), np.asarray(lat)
    step = haversine_m(lon[:-1], lat[:-1], lon[1:], lat[1:])
    # No distance across the gap between two lines.
    for s in starts:
        step[s - 1] = 0
    dist = np.concatenate([[0.0], np.cumsum(step)])
    return Samples(x=x, y=y, lon=lon, lat=lat, dist_m=dist, line_starts=starts)
