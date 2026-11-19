import pytest

from app.dem import TooLargeError, tile_names, window
import numpy as np


def test_tile_names_are_north_west_corners():
    assert tile_names((-107.05, 38.85, -107.01, 38.9)) == ["n39w108"]
    assert tile_names((-108.2, 38.9, -107.9, 39.1)) == ["n39w109", "n39w108", "n40w109", "n40w108"]


def test_window_is_snapped_and_capped():
    w = window(np.array([1003.0, 2004.0]), np.array([5001.0, 5002.0]), 1500)
    assert w == (-500.0, 3500.0, 3510.0, 6510.0)
    with pytest.raises(TooLargeError):
        window(np.array([0.0, 30_000.0]), np.array([0.0, 10_000.0]), 1500)
