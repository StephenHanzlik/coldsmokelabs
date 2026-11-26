import math

import numpy as np

from app.terrain import aspect_index, names, slope_aspect


def plane(dz_east, dz_north, n=20, cell=10.0):
    """A plane rising dz_east per metre east and dz_north per metre north."""
    rows, cols = np.mgrid[0:n, 0:n]
    x = cols * cell
    y = (n - rows) * cell
    return (1000 + dz_east * x + dz_north * y).astype(np.float32)


def test_slope_and_aspect_of_planes():
    t = math.tan(math.radians(35))
    cases = {
        "N": (0, -t),  # falls to the north
        "E": (-t, 0),
        "S": (0, t),
        "W": (t, 0),
    }
    for want, (de, dn) in cases.items():
        slope, aspect = slope_aspect(plane(de, dn), 10.0, -9999.0)
        assert abs(slope[10, 10] - 35) < 0.01, want
        assert names(aspect_index(aspect[10:11, 10:11]).ravel()) == [want]


def test_northeast_and_sector_edges():
    a = np.array([0.0, 22.4, 22.6, 45.0, 337.6, 337.4, np.nan])
    assert aspect_index(a).tolist() == [0, 0, 1, 1, 0, 7, -1]
    slope, aspect = slope_aspect(plane(-0.5, -0.5), 10.0, -9999.0)
    assert names(aspect_index(aspect[10:11, 10:11]).ravel()) == ["NE"]


def test_nodata_gives_nan():
    dem = plane(0.3, 0)
    dem[5, 5] = -9999.0
    slope, _ = slope_aspect(dem, 10.0, -9999.0)
    assert np.isnan(slope[5, 5]) and np.isnan(slope[5, 6]) and not np.isnan(slope[10, 10])
