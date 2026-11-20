import math

import numpy as np

from app import flowpy_run
from app.release import need_height, reachable, toward_route

CAP = 270.0


def line_dem(z):
    return np.array([z], dtype=np.float32)


def one(mask_col, dem, route_col, alpha, cap=CAP):
    mask = np.zeros_like(dem, dtype=bool)
    mask[0, mask_col] = True
    return bool(reachable(mask, dem, np.array([[0, route_col]]), alpha, 10.0, cap)[0, mask_col])


def test_reach_follows_the_alpha_angle():
    # A release cell 100 m above flat ground, 200 m from the route: its path
    # gets there at alpha 25 (4.7 m lost a cell) but not at 30 (5.8 m).
    z = [0.0] * 30
    z[20] = 100.0
    dem = line_dem(z)
    assert one(20, dem, 0, 25)
    assert not one(20, dem, 0, 30)


def _slope_to_flat(ridge=None):
    # A 200 m slope (cols 20 to 30, 20 m a cell) above 200 m of flat ground,
    # with the route at col 0. The straight energy line at alpha 20 from the
    # top (200 m - 300 m * tan 20 = 91 m) clears the route either way.
    z = [0.0] * 20 + [20.0 * i for i in range(11)]
    if ridge is not None:
        z[9] = ridge
    return line_dem(z)


def test_a_ridge_between_blocks_the_path():
    # A path from the top reaches col 11 with about 131 m of energy height,
    # so it can't climb a 140 m ridge at col 9, though the line clears it.
    assert one(30, _slope_to_flat(), 0, 20)
    assert one(30, _slope_to_flat(ridge=100.0), 0, 20)
    assert not one(30, _slope_to_flat(ridge=140.0), 0, 20)


def test_the_speed_cap_shortens_the_path():
    # Capped at 50 m, a path leaves the slope with 50 m and loses 3.6 m a
    # cell on the flat: it stops after 13 of the 20 cells.
    assert not one(30, _slope_to_flat(), 0, 20, cap=50.0)
    assert one(30, _slope_to_flat(), 8, 20, cap=50.0)
    need = need_height(_slope_to_flat(), np.array([[0, 0]]), 20, 10.0, 50.0)
    assert np.isinf(need[0, 30])


def test_no_route_cells_keeps_nothing():
    mask = np.ones((3, 3), dtype=bool)
    assert not reachable(mask, np.zeros((3, 3)), np.zeros((0, 2), dtype=int), 23, 10.0, CAP).any()


def _bowl(n=36, seed=7):
    """Rough terrain: a slope with a ridge and noise, so paths split."""
    rng = np.random.default_rng(seed)
    r, c = np.mgrid[0:n, 0:n]
    z = 400 - r * 7.0 + 25 * np.sin(c / 4.0) + rng.normal(0, 2.0, (n, n))
    z[:, n // 2 - 1:n // 2 + 1] += 30  # a ridge down the middle
    return z.astype(np.float32)


def test_kept_cells_reach_the_route_exactly_as_flowpy_says():
    # Every start cell run through Flow-Py on its own: the filter must keep
    # each one whose path touches the route.
    dem = _bowl()
    route = np.array([[30, c] for c in range(4, 14)])
    for cap in (CAP, 8.0):
        mask = np.zeros_like(dem, dtype=bool)
        mask[2:12:3, 2:34:3] = True
        kept = reachable(mask, dem, route, 23, 10.0, cap)
        for rr, cc in zip(*np.nonzero(mask)):
            one_cell = np.zeros_like(dem)
            one_cell[rr, cc] = 1
            hit, _ = flowpy_run.run(dem, one_cell, 23, 10.0, -9999.0, 8.0, 3e-4, cap)
            if hit[route[:, 0], route[:, 1]].any():
                assert kept[rr, cc], (cap, rr, cc)
        if cap < CAP:
            assert kept.sum() < mask.sum()


def test_dead_ends_are_trimmed():
    # A crest at col 10, the route at col 0 down its west side and a valley
    # down its east side. Flow-Py runs the crest's path down both sides;
    # only the west side can reach the route.
    z = [float(i) * 15 for i in range(11)] + [150.0 - i * 15 for i in range(1, 11)]
    dem = np.repeat(line_dem(z), 3, axis=0)  # three rows, so Flow-Py has a 3x3 window
    route = np.array([[1, 0]])
    need = need_height(dem, route, 20, 10.0, CAP)
    one_cell = np.zeros_like(dem)
    one_cell[1, 10] = 1
    reach, z_delta = flowpy_run.run(dem, one_cell, 20, 10.0, -9999.0, 8.0, 3e-4, CAP)
    kept = toward_route(reach, z_delta, need)
    assert reach[1, 14] and not kept[1, 14]  # east of the crest: a dead end
    assert kept[1, 10] and kept[1, 3]


def test_buffer_offsets():
    from app.release import buffer_offsets, track_cells
    assert len(buffer_offsets(0, 10.0)) == 1
    assert len(buffer_offsets(10, 10.0)) == 9  # the cell and its eight neighbours
    cells = track_cells(np.array([[5, 5]]), (10, 10), 10, 10.0)
    assert len(cells) == 9 and [4, 4] in cells.tolist()
    # Clipped at the grid's edge.
    assert len(track_cells(np.array([[0, 0]]), (10, 10), 10, 10.0)) == 4
