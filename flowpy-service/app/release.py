"""Potential release areas: where an avalanche could start.

A cell can release when its slope is in the model's release range (30 to
60 degrees by default, app/model.py) and it faces one of the run's aspects. Elevation bands are not used yet (the
app has no treeline elevations), so a problem covers its aspects at every
elevation.

Only release cells whose avalanche could reach the route are kept, and
the check follows Flow-Py's own energy rule over the ground between. Flow-Py
moves a path from a cell to a neighbour only while the energy height there,

    z_delta' = min(z_delta + (z_cell - z_next) - step * tan(alpha), max_z_delta),

stays above zero; a release cell starts at z_delta = 0. need_height() works
back from the track (the route's cells and those within the track buffer): need[c] is the least energy height a path at c must
carry to reach a track cell, through any chain of neighbours. A release
cell is kept when need is 0 there. A ridge or a rise between a slope and
the route, a slope that drains away from it, or a speed cap too low to
carry a path over a bump all leave need above 0, and the cell is dropped.

Flow-Py also stops a path for reasons this check leaves out (the flux
threshold, persistence, no flow back to a parent), so the kept set is a
superset: no cell whose path could reach the route is ever dropped. A
dropped cell's path never reaches the route, so no crossing is lost. Flow-Py
skips a start cell that an earlier path ran over, so a kept cell that a
dropped cell's path used to hide now runs its own path: a crossing can be
added, never removed. On Red Lady Bowl the crossings came out the same.
Dropped cells are most of the cost.
"""

from __future__ import annotations

import math

import numpy as np

from .terrain import aspect_mask

# Float slack on the energy height, so rounding never drops a reachable cell.
EPS = 1e-6

# The eight neighbours, as (row, col) offsets.
_STEPS = [(-1, -1), (-1, 0), (-1, 1), (0, -1), (0, 1), (1, -1), (1, 0), (1, 1)]


def release_mask(slope: np.ndarray, aspect_idx: np.ndarray, aspects: list[str],
                 min_deg: float = 30.0, max_deg: float = 60.0) -> np.ndarray:
    with np.errstate(invalid="ignore"):
        steep = (slope >= min_deg) & (slope <= max_deg)
    return steep & aspect_mask(aspect_idx, aspects)


def route_cells(rows: np.ndarray, cols: np.ndarray, shape) -> np.ndarray:
    """The distinct cells the route samples fall in, as (row, col) pairs."""
    inside = (rows >= 0) & (rows < shape[0]) & (cols >= 0) & (cols < shape[1])
    return np.unique(np.stack([rows[inside], cols[inside]], axis=1), axis=0)


def buffer_offsets(buffer_m: float, cell_size: float) -> np.ndarray:
    """The (row, col) offsets of the cells within buffer_m of a cell: those
    whose centres are no more than buffer_m plus half a cell away, so a 10 m
    buffer on the 10 m grid takes the eight neighbours. (0, 0) alone for 0."""
    r = int(math.ceil(buffer_m / cell_size))
    dr, dc = np.mgrid[-r:r + 1, -r:r + 1]
    keep = np.hypot(dr, dc) * cell_size <= buffer_m + cell_size / 2
    return np.stack([dr[keep], dc[keep]], axis=1)


def track_cells(route_rc: np.ndarray, shape, buffer_m: float, cell_size: float) -> np.ndarray:
    """The route's cells and those within buffer_m of them, as (row, col)
    pairs: the track a path has to reach to count."""
    if len(route_rc) == 0:
        return route_rc
    offs = buffer_offsets(buffer_m, cell_size)
    cells = (route_rc[:, None, :] + offs[None, :, :]).reshape(-1, 2)
    inside = (cells[:, 0] >= 0) & (cells[:, 0] < shape[0]) & (cells[:, 1] >= 0) & (cells[:, 1] < shape[1])
    return np.unique(cells[inside], axis=0)


def need_height(dem: np.ndarray, route_rc: np.ndarray, alpha_deg: float, cell_size: float,
                max_z_delta: float, nodata: float | None = None) -> np.ndarray:
    """For every cell, the least energy height a path there must carry to
    reach a route cell (0 on the route), or inf where no path can.

    A Bellman-Ford over the grid, each pass relaxing all cells through all
    eight neighbours at once. need can fall along a chain (a drop gives
    energy), so Dijkstra's ordering doesn't hold; passes repeat until
    nothing changes, at most about the longest chain in cells.
    """
    rows, cols = dem.shape
    z = dem.astype(np.float64)
    blocked = np.zeros(dem.shape, dtype=bool) if nodata is None else (dem == nodata)
    need = np.full(dem.shape, np.inf)
    if len(route_rc):
        need[route_rc[:, 0], route_rc[:, 1]] = 0.0
    need[blocked] = np.inf
    tan_a = math.tan(math.radians(alpha_deg))

    # Pad by one cell so each neighbour is a plain slice.
    zp = np.pad(z, 1, constant_values=np.nan)
    terms = []
    for dr, dc in _STEPS:
        zn = zp[1 + dr:1 + dr + rows, 1 + dc:1 + dc + cols]
        loss = math.hypot(dr, dc) * cell_size * tan_a
        # Energy gained stepping from c to its neighbour n: z_c - z_n - loss.
        gain = z - zn - loss
        gain[np.isnan(gain)] = -np.inf  # off the grid
        terms.append((dr, dc, gain))

    while True:
        np_ = np.pad(need, 1, constant_values=np.inf)
        best = need.copy()
        for dr, dc, gain in terms:
            nn = np_[1 + dr:1 + dr + rows, 1 + dc:1 + dc + cols]
            # Arriving at n with any positive height reaches it, so a path
            # at c needs x with x + gain > 0 and min(x + gain, cap) >= need[n].
            with np.errstate(invalid="ignore"):
                cand = np.maximum(np.maximum(nn, EPS) - gain, 0.0)
            cand[(nn > max_z_delta) | np.isnan(cand)] = np.inf
            np.minimum(best, cand, out=best)
        best[blocked] = np.inf
        best[best > max_z_delta] = np.inf
        if np.array_equal(best, need):
            return need
        need = best


def toward_route(reach: np.ndarray, z_delta: np.ndarray, need: np.ndarray) -> np.ndarray:
    """reach without its dead ends: the cells a path reached with less energy
    than it needs there to go on to the track.

    Flow-Py spreads a path to every lower neighbour, so a release cell on a
    crest beside the route also sends a path down the far side, a path that
    crosses the route runs on past it, and a path that stops short of the
    route stops. None of them reach the track from there. Dropping them
    leaves the track cells (need 0) and so every crossing as it was. z_delta
    is the largest energy height any path carried in the cell.
    """
    return reach & (need <= z_delta.astype(np.float64) + EPS)


def reachable(mask: np.ndarray, dem: np.ndarray, route_rc: np.ndarray, alpha_deg: float, cell_size: float,
              max_z_delta: float, nodata: float | None = None) -> np.ndarray:
    """mask with only the release cells whose path could reach a route cell."""
    if not mask.any() or len(route_rc) == 0:
        return np.zeros_like(mask)
    need = need_height(dem, route_rc, alpha_deg, cell_size, max_z_delta, nodata)
    return mask & (need <= EPS)
