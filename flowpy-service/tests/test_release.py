import math

import numpy as np

from app.release import reachable


def test_reach_follows_the_alpha_angle():
    # A release cell 100 m above the route and 200 m from it: reachable at
    # alpha 25 (tan 0.47, 93 m of drop needed) but not at 30 (115 m).
    dem = np.zeros((1, 30), dtype=np.float32)
    dem[0, 20] = 100.0
    mask = np.zeros_like(dem, dtype=bool)
    mask[0, 20] = True
    route = np.array([[0, 0]])
    assert reachable(mask, dem, route, 25, 10.0)[0, 20]
    assert not reachable(mask, dem, route, 30, 10.0)[0, 20]


def test_no_route_cells_keeps_nothing():
    mask = np.ones((3, 3), dtype=bool)
    assert not reachable(mask, np.zeros((3, 3)), np.zeros((0, 2), dtype=int), 23, 10.0).any()
