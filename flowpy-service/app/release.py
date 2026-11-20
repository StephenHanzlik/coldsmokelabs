"""Potential release areas: where an avalanche could start.

A cell can release when it's between MIN_RELEASE_SLOPE and MAX_RELEASE_SLOPE
and faces one of the run's aspects. Elevation bands are not used yet (the
app has no treeline elevations), so a problem covers its aspects at every
elevation.

Only release cells whose avalanche could reach the route are kept. Flow-Py
stops a path where its energy line, falling at the alpha angle from the
release, meets the ground, and the path is never shorter than the straight
line. So a release cell at height z can reach a route cell at height z_r a
horizontal distance d away only if z - z_r >= d * tan(alpha). Cells that
can't reach any route cell are dropped before Flow-Py runs: their paths
can't touch the route, and they are most of the cost.
"""

from __future__ import annotations

import math

import numpy as np

from .terrain import aspect_mask

MIN_RELEASE_SLOPE = 30.0
MAX_RELEASE_SLOPE = 60.0

# Route cells compared at a time against every release cell.
_CHUNK = 4096


def release_mask(slope: np.ndarray, aspect_idx: np.ndarray, aspects: list[str]) -> np.ndarray:
    with np.errstate(invalid="ignore"):
        steep = (slope >= MIN_RELEASE_SLOPE) & (slope <= MAX_RELEASE_SLOPE)
    return steep & aspect_mask(aspect_idx, aspects)


def route_cells(rows: np.ndarray, cols: np.ndarray, shape) -> np.ndarray:
    """The distinct cells the route samples fall in, as (row, col) pairs."""
    inside = (rows >= 0) & (rows < shape[0]) & (cols >= 0) & (cols < shape[1])
    return np.unique(np.stack([rows[inside], cols[inside]], axis=1), axis=0)


def reachable(mask: np.ndarray, dem: np.ndarray, route_rc: np.ndarray, alpha_deg: float, cell_size: float) -> np.ndarray:
    """mask with only the release cells that could reach a route cell."""
    rr, rc = np.nonzero(mask)
    if len(rr) == 0 or len(route_rc) == 0:
        return np.zeros_like(mask)
    tan_a = math.tan(math.radians(alpha_deg))
    # A cell's worth of slack, so rounding to cells never drops a reachable one.
    slack = tan_a * cell_size * math.sqrt(2)
    z = dem[rr, rc].astype(np.float64)
    xr = rc.astype(np.float64) * cell_size
    yr = rr.astype(np.float64) * cell_size
    tz = dem[route_rc[:, 0], route_rc[:, 1]].astype(np.float64)
    tx = route_rc[:, 1].astype(np.float64) * cell_size
    ty = route_rc[:, 0].astype(np.float64) * cell_size

    keep = np.zeros(len(rr), dtype=bool)
    for start in range(0, len(tz), _CHUNK):
        sz, sx, sy = tz[start:start + _CHUNK], tx[start:start + _CHUNK], ty[start:start + _CHUNK]
        todo = ~keep
        if not todo.any():
            break
        idx = np.nonzero(todo)[0]
        for i0 in range(0, len(idx), _CHUNK):
            j = idx[i0:i0 + _CHUNK]
            d = np.hypot(xr[j, None] - sx[None, :], yr[j, None] - sy[None, :])
            ok = (z[j, None] - sz[None, :]) - d * tan_a >= -slack
            keep[j] |= ok.any(axis=1)
    out = np.zeros_like(mask)
    out[rr[keep], rc[keep]] = True
    return out
