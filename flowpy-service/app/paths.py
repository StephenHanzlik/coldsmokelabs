"""Flow-Py's reach as polygons, and where the route meets it.

Each connected area a run reaches is one path (one polygon, which can hold
several merged paths), with the steepest release slope and the aspects of
the release cells inside it. A crossing is a stretch of route samples with
one of the path's cells within the track buffer, from_m to to_m along the
route. Only paths that cross the route are answered (unless the request
turns its reach_track filter off, pipeline.py): the reach has already
been trimmed to the cells that can go on to the track (release.toward_route),
so what's left of a path that never touches it is a slope beside the route,
not one over it.

A steep stretch is a run of route samples on slopes of 30 degrees or more:
the route itself in avalanche terrain, with the aspects it faces there.
"""

from __future__ import annotations

import numpy as np
from rasterio.features import shapes
from rasterio.warp import transform_geom
from scipy import ndimage
from shapely.geometry import mapping, shape
from shapely.ops import unary_union

from .route import WGS84, Samples
from .terrain import names

STEEP_SLOPE = 30.0

# Polygon outlines are simplified to within this many metres (half a cell),
# which keeps a run's answer small enough to store whole.
SIMPLIFY_M = 5.0

# Two stretches closer than this are one: a single gentler sample in a
# steep pitch doesn't split it.
JOIN_GAP_M = 15.0

# Coordinates are rounded to 6 decimals (about 0.1 m), as the app stores them.
PRECISION = 6


def _runs(flags: np.ndarray, samples: Samples, join_gap_m: float):
    """(first, last) sample indexes of each run of True, joined across gaps
    of join_gap_m or less, never across a gap between two lines."""
    out = []
    idx = np.nonzero(flags)[0]
    if len(idx) == 0:
        return out
    breaks = set(samples.line_starts)
    first = prev = int(idx[0])
    for i in idx[1:]:
        i = int(i)
        new_line = any(prev < b <= i for b in breaks)
        gap = i > prev + 1 and samples.dist_m[i] - samples.dist_m[prev] > join_gap_m
        if new_line or gap:
            out.append((first, prev))
            first = i
        prev = i
    out.append((first, prev))
    return out


def _stretch(samples: Samples, a: int, b: int) -> dict:
    return {"from_m": round(float(samples.dist_m[a]), 1), "to_m": round(float(samples.dist_m[b]), 1)}


def _line(samples: Samples, a: int, b: int) -> dict:
    # Every other sample (10 m) is plenty to draw it.
    keep = list(range(a, b + 1, 2))
    if keep[-1] != b:
        keep.append(b)
    if len(keep) == 1:
        keep.append(b)
    coords = [[round(float(samples.lon[i]), PRECISION), round(float(samples.lat[i]), PRECISION)] for i in keep]
    return {"type": "LineString", "coordinates": coords}


def steep_stretches(samples: Samples, slope_at: np.ndarray, aspect_idx_at: np.ndarray) -> list[dict]:
    with np.errstate(invalid="ignore"):
        steep = slope_at >= STEEP_SLOPE
    out = []
    for a, b in _runs(steep, samples, JOIN_GAP_M):
        part = slice(a, b + 1)
        on = steep[part]
        out.append({
            **_stretch(samples, a, b),
            "max_slope_deg": round(float(np.nanmax(slope_at[part])), 1),
            # The aspects of the steep samples only.
            "aspects": names(aspect_idx_at[part][on]),
            "geometry": _line(samples, a, b),
        })
    return out


def paths(reach: np.ndarray, release: np.ndarray, slope: np.ndarray, aspect_idx: np.ndarray,
          grid, samples: Samples, sample_rc, run_id: str, offsets: np.ndarray | None = None,
          touching_only: bool = True) -> list[dict]:
    """The paths that cross the route, or with touching_only off (the
    request's reach_track filter), every path, those that miss the route with
    no crossings. offsets are the cells around each route sample that count
    as on the track (release.buffer_offsets); the sample's own cell alone by
    default."""
    labels, n = ndimage.label(reach, structure=np.ones((3, 3), dtype=int))
    if n == 0:
        return []
    ids = np.arange(1, n + 1)
    rel = release & reach
    max_slope = ndimage.maximum(np.where(rel, slope, -1), labels, ids)

    # Which paths each route sample has within its buffer.
    if offsets is None:
        offsets = np.zeros((1, 2), dtype=int)
    rows, cols = sample_rc
    hits = np.zeros((n + 1, len(rows)), dtype=bool)
    for dr, dc in offsets:
        r, c = rows + dr, cols + dc
        inside = (r >= 0) & (r < labels.shape[0]) & (c >= 0) & (c < labels.shape[1])
        lab = np.zeros(len(rows), dtype=labels.dtype)
        lab[inside] = labels[r[inside], c[inside]]
        hits[lab, np.arange(len(rows))] = True
    hits[0] = False

    rel_labels = labels[rel]
    rel_aspects = aspect_idx[rel]
    cells = np.bincount(labels.ravel(), minlength=n + 1)

    geoms = {}
    for geom, value in shapes(labels.astype(np.int32), mask=labels > 0, connectivity=8, transform=grid.transform):
        k = int(value)
        geoms.setdefault(k, []).append(shape(geom))

    out = []
    for k in ids:
        k = int(k)
        poly = geoms.get(k)
        if not poly or (touching_only and not hits[k].any()):
            continue
        g = poly[0] if len(poly) == 1 else unary_union(poly)
        g = g.simplify(SIMPLIFY_M, preserve_topology=True)
        crossings = [_stretch(samples, a, b) for a, b in _runs(hits[k], samples, 0.0)]
        out.append({
            "id": f"{run_id}-{len(out) + 1}",
            "max_release_slope_deg": round(float(max_slope[k - 1]), 1) if max_slope[k - 1] >= 0 else None,
            "release_aspects": names(rel_aspects[rel_labels == k]),
            "area_m2": round(float(cells[k]) * grid.cell_size ** 2),
            "crossings": crossings,
            "geometry": transform_geom(grid.crs, WGS84, mapping(g), precision=PRECISION),
        })
    return out
