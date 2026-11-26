"""Slope and aspect from the DEM, and the eight compass aspects."""

from __future__ import annotations

import numpy as np

ASPECTS = ["N", "NE", "E", "SE", "S", "SW", "W", "NW"]


def slope_aspect(dem: np.ndarray, cell_size: float, nodata: float):
    """Slope in degrees and aspect in degrees clockwise from grid north (the
    way the slope faces, downhill). NaN where the DEM has no data nearby.

    Grid north is UTM north, a degree or two off true north away from a
    zone's central meridian: well inside one 45 degree aspect sector.
    """
    z = dem.astype(np.float64)
    z[dem == nodata] = np.nan
    # Rows run north to south, so the first axis' gradient is -dz/dnorth.
    dz_drow, dz_dx = np.gradient(z, cell_size)
    dz_dnorth = -dz_drow
    slope = np.degrees(np.arctan(np.hypot(dz_dx, dz_dnorth)))
    # Downhill is the negative gradient; atan2(east, north) is the bearing.
    aspect = np.degrees(np.arctan2(-dz_dx, -dz_dnorth)) % 360
    # A central difference skips the cell itself, so a missing cell between
    # two good ones would still get a slope.
    slope[dem == nodata] = np.nan
    aspect[dem == nodata] = np.nan
    return slope, aspect


def aspect_index(aspect: np.ndarray) -> np.ndarray:
    """0 to 7 into ASPECTS: N is 337.5 to 22.5, and so on clockwise. -1 where
    the aspect is NaN."""
    idx = np.floor(((np.nan_to_num(aspect, nan=-1.0) + 22.5) % 360) / 45).astype(np.int8)
    idx[np.isnan(aspect)] = -1
    return idx


def aspect_mask(idx: np.ndarray, aspects: list[str]) -> np.ndarray:
    wanted = [ASPECTS.index(a) for a in aspects]
    return np.isin(idx, wanted)


def names(indexes) -> list[str]:
    """Aspect names in compass order."""
    return [ASPECTS[i] for i in sorted(set(int(i) for i in indexes if i >= 0))]
