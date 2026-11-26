"""A route's avalanche paths with AvaFrame's com1DFA: the shared pipeline
(pipeline.py, copied from flowpy-service/) with com1DFA, the dense flow
avalanche model, as its engine.

com4FlowPy and Flow-Py spread a path by the alpha angle's energy line.
com1DFA simulates the flow itself: the release cells' snow (as particles)
slides down the DEM under gravity and a friction model, and a cell is
reached where the peak pressure gets to the request's limit. The pipeline
still needs an energy height in each cell for rule 2 (the flow with the
energy to go on to the track): here it's the velocity height of the peak
flow speed, v² / 2g.

The request and the answer are the Flow-Py service's, with one more object,
`dfa` (app/dfa.py), for com1DFA's own settings, which the answer echoes in
`parameters.dfa`.
"""

from __future__ import annotations

import contextlib
import logging
import os
import pathlib
import tempfile

import numpy as np
import rasterio
from rasterio.warp import Resampling, reproject
from scipy import ndimage

from avaframe.com1DFA import com1DFA
from avaframe.in3Utils import cfgUtils, initializeProject

from . import dem
from . import dfa as dfamod
from . import pipeline
from .pipeline import BadRequest, check_runs  # noqa: F401 (the service's API)

# Keep AvaFrame's INFO logs off container stdout: the pipeline's JSON lines
# are the telemetry.
logging.getLogger("avaframe").setLevel(logging.WARNING)

SERVICE_VERSION = "com1dfa-1"
AVAFRAME_COMMIT = os.environ.get("AVAFRAME_COMMIT", "")

GRAVITY = 9.81

# com1DFA can't start particles at the DEM's edge or beside a hole in it:
# their flow depth there is 0, and its compiled part then corrupts memory
# and aborts the process ("free(): invalid next size"). So release cells
# this close to either are left out of the simulation (5 cells, 50 m; the
# window's margin is 1.5 km).
EDGE_CELLS = 5


class _InProcessPool:
    """multiprocessing.Pool's few methods com1DFAMain calls, run in this
    process. A run here is one simulation, so a pool has nothing to share
    out, and com1DFA's forked worker hung with no error in the container
    (idle, with the parent waiting on it). In process, an error in the
    simulation reaches the service and answers 500."""

    def __init__(self, processes=None):
        pass

    def __enter__(self):
        return self

    def __exit__(self, *exc):
        return False

    def map(self, fn, items):
        return [fn(item) for item in items]

    def close(self):
        pass

    def join(self):
        pass


com1DFA.Pool = _InProcessPool

# The answer's (and the engine's) peak fields.
PEAK_FIELDS = ("ppr", "pft", "pfv")


def engine_for(settings: dfamod.DFA):
    """A pipeline.Engine that runs com1DFA with these settings."""

    def engine(grid: dem.Grid, mask: np.ndarray, run: dict, model) -> tuple[np.ndarray, np.ndarray]:
        out = run_com1dfa(grid, mask, settings)
        with np.errstate(invalid="ignore"):
            reached = (out["ppr"] >= settings.min_pressure_kpa) | (mask > 0)
            speed = np.where(np.isfinite(out["pfv"]) & (out["pfv"] > 0), out["pfv"], 0.0)
        z_delta = (speed ** 2 / (2 * GRAVITY)).astype(np.float32)
        return reached, z_delta

    return engine


def calculate(body: dict, read_dem=dem.read) -> dict:
    try:
        settings = dfamod.parse(body.get("dfa"))
    except dfamod.DFAError as e:
        raise BadRequest(str(e)) from e
    out = pipeline.calculate(body, engine_for(settings), read_dem=read_dem)
    out["parameters"]["dfa"] = settings.as_dict()
    return {"service_version": SERVICE_VERSION, "flowpy_commit": "", "avaframe_commit": AVAFRAME_COMMIT, **out}


def module_config(settings: dfamod.DFA, cell_size: float):
    """com1DFA's configuration for one simulation with these settings."""
    cfg = cfgUtils.getModuleConfig(com1DFA, toPrint=False, onlyDefault=True)
    g = cfg["GENERAL"]
    # No entrainment, resistance, or secondary release: the inputs are the
    # DEM and the release raster only.
    g["simTypeList"] = "null"
    g["secRelArea"] = "False"
    g["resType"] = "|".join(PEAK_FIELDS)
    g["tSteps"] = ""
    # The release raster's values are its thickness.
    g["relThFromFile"] = "True"
    # Simulate on the DEM's own cells, so the peak fields line up with it.
    g["meshCellSize"] = str(cell_size)
    g["frictModel"] = settings.friction_model
    g["musamosat"] = str(settings.mu)
    g["muvoellmy"] = str(settings.mu)
    g["mucoulomb"] = str(settings.mu)
    g["xsivoellmy"] = str(settings.xsi)
    g["rho"] = str(settings.density_kg_m3)
    g["tEnd"] = str(settings.t_end_s)
    g["stopCrit"] = str(settings.stop_energy_pct / 100)
    cfg["EXPORTS"]["exportData"] = "True"
    return cfg


def main_config(avadir: pathlib.Path):
    """AvaFrame's general configuration: one process (a run is one
    simulation, so there's nothing to share), and no plots or reports."""
    cfg = cfgUtils.getGeneralConfig()
    cfg["MAIN"]["avalancheDir"] = str(avadir)
    cfg["MAIN"]["nCPU"] = "1"
    for flag in ("showPlot", "savePlot", "createReport", "ReportDir", "reportOneFile", "debugPlot"):
        if flag in cfg["FLAGS"]:
            cfg["FLAGS"][flag] = "False"
    return cfg


def inside_edge(release: np.ndarray, valid: np.ndarray, cells: int = EDGE_CELLS) -> np.ndarray:
    """release without the cells within `cells` of the grid's edge or of a
    cell with no elevation."""
    keep = np.pad(valid, 1, constant_values=False)
    keep = ndimage.binary_erosion(keep, structure=np.ones((3, 3), dtype=bool), iterations=cells)[1:-1, 1:-1]
    return release & keep


def run_com1dfa(grid: dem.Grid, release_mask: np.ndarray, settings: dfamod.DFA) -> dict[str, np.ndarray]:
    """Run com1DFA once on a dem.Grid from the release mask's cells, and
    answer its peak fields on the grid: pressure (kPa), flow thickness (m),
    and flow speed (m/s), 0 where the flow never got to."""
    if release_mask.shape != grid.dem.shape:
        raise ValueError(f"release_mask shape {release_mask.shape} != grid shape {grid.dem.shape}")

    release = inside_edge(release_mask > 0, grid.dem != dem.NODATA)
    if not release.any():
        empty = np.zeros(grid.dem.shape, dtype=np.float32)
        return {name: empty for name in PEAK_FIELDS}

    with tempfile.TemporaryDirectory(prefix="com1dfa_") as tmpdir:
        avadir = pathlib.Path(tmpdir) / "route"
        avadir.mkdir(parents=True)
        initializeProject.initializeFolderStruct(str(avadir))
        _write_raster(avadir / "Inputs" / "DEM.asc", grid.dem.astype(np.float32), grid, "AAIGrid")
        thickness = np.where(release, settings.release_thickness_m, 0.0).astype(np.float32)
        _write_raster(avadir / "Inputs" / "REL" / "release.tif", thickness, grid, "GTiff")

        prev_cwd = os.getcwd()
        try:
            # AvaFrame writes some of its files relative to the working folder.
            os.chdir(tmpdir)
            # com1DFA prints every time step; container stdout is the
            # telemetry (the pipeline's JSON lines), so those go nowhere.
            with open(os.devnull, "w") as quiet, contextlib.redirect_stdout(quiet):
                com1DFA.com1DFAMain(main_config(avadir), cfgInfo=module_config(settings, grid.cell_size))
        finally:
            os.chdir(prev_cwd)

        peak_dir = avadir / "Outputs" / "com1DFA" / "peakFiles"
        return {name: _read_peak(peak_dir, name, grid) for name in PEAK_FIELDS}


def _write_raster(path: pathlib.Path, values: np.ndarray, grid: dem.Grid, driver: str) -> None:
    rows, cols = values.shape
    profile = {
        "driver": driver,
        "height": rows,
        "width": cols,
        "count": 1,
        "dtype": "float32",
        "transform": grid.transform,
        "nodata": dem.NODATA,
    }
    if driver == "GTiff":
        profile["crs"] = grid.crs
    with rasterio.open(path, "w", **profile) as dst:
        dst.write(values, 1)


def _read_peak(peak_dir: pathlib.Path, name: str, grid: dem.Grid) -> np.ndarray:
    """One peak field, warped onto the grid (com1DFA writes it on its own
    copy of the DEM's cells, with no CRS)."""
    matches = sorted(p for p in peak_dir.glob(f"*_{name}.*") if p.suffix in (".asc", ".tif"))
    if not matches:
        found = [p.name for p in peak_dir.rglob("*")] if peak_dir.exists() else []
        raise RuntimeError(f"com1DFA did not write its {name} field in {peak_dir}; found {found}")
    out = np.zeros(grid.dem.shape, dtype=np.float32)
    with rasterio.open(matches[0]) as src:
        reproject(
            source=rasterio.band(src, 1),
            destination=out,
            src_transform=src.transform,
            src_crs=src.crs or grid.crs,
            src_nodata=src.nodata,
            dst_transform=grid.transform,
            dst_crs=grid.crs,
            dst_nodata=0,
            resampling=Resampling.nearest,
        )
    return np.nan_to_num(out, nan=0.0)
