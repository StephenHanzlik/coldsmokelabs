"""One Flow-Py run, through its core module.

Flow-Py (https://github.com/StephenHanzlik/FlowPy, a fork of
avaframe/FlowPy) is a desktop tool: main.py opens a PyQt5 window, tiles the
input rasters, and runs flow_core.calculation on each tile in a process
pool. A route's window is one tile, so this calls flow_core.calculation
directly, with the inputs it reads from disk (dem_0_0.npy, init_0_0.npy,
and infra_0_0.npy in a temporary directory), and reads back res_count_0_0,
the number of paths through each cell.

Flow-Py is GPL-3.0. It's copied into the image unmodified (see
NOTICE.md); this module only calls it.
"""

from __future__ import annotations

import contextlib
import io
import os
import tempfile

import numpy as np

import flow_core  # from FLOWPY_DIR on PYTHONPATH (Dockerfile)

# Flow-Py's other parameters, from its published avalanche setup: the
# exponent that spreads a path sideways, the flux below which a path stops
# spreading, and the cap on the energy line height (270 m, about 73 m/s).
EXPONENT = 8.0
FLUX_THRESHOLD = 3e-4
MAX_Z_DELTA = 270.0


def _start_cells(dem, release):
    """flow_core.get_start_idx, vectorized: the release cells, highest
    first, ties broken by row then column, both descending, exactly as
    Flow-Py's sort orders them. Flow-Py calls it after every path, and its
    Python loop over every release cell is most of a run's time."""
    rows, cols = np.nonzero(release > 0)
    if len(rows) == 0:
        return rows, cols
    order = np.lexsort((cols, rows, dem[rows, cols]))[::-1]
    return tuple(rows[order].tolist()), tuple(cols[order].tolist())


flow_core.get_start_idx = _start_cells


def run(dem: np.ndarray, release: np.ndarray, alpha_deg: float, cell_size: float, nodata: float) -> np.ndarray:
    """The cells some path reaches (release cells included), as a bool grid."""
    if not release.any():
        return np.zeros(dem.shape, dtype=bool)
    with tempfile.TemporaryDirectory(prefix="flowpy-") as tmp:
        tmp += os.sep
        np.save(tmp + "dem_0_0.npy", dem.astype(np.float32))
        np.save(tmp + "init_0_0.npy", release.astype(np.float32))
        np.save(tmp + "infra_0_0.npy", np.zeros(dem.shape, dtype=np.float32))
        args = (0, 0, alpha_deg, EXPONENT, cell_size, nodata, FLUX_THRESHOLD, MAX_Z_DELTA, tmp)
        # Flow-Py writes a progress line for every start cell.
        with contextlib.redirect_stdout(io.StringIO()):
            flow_core.calculation(args)
        count = np.load(tmp + "res_count_0_0.npy")
    return count > 0
