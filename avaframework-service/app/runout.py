"""A route's avalanche paths with AvaFrame's com4FlowPy: the shared pipeline
(pipeline.py, copied from flowpy-service/) with com4FlowPy, on Numba, as
its engine, without the web layer.

The request and the answer are the Flow-Py service's, filters included, so
the backend calls both services the same way (internal/runout, Client).
"""

from __future__ import annotations

import logging
import os
import pathlib
import tempfile

import numpy as np
import rasterio
from avaframe import runCom4FlowPy
from avaframe.com4FlowPy import com4FlowPy
from avaframe.in3Utils import cfgUtils, initializeProject

from . import dem
from . import pipeline
from .pipeline import BadRequest, check_runs  # noqa: F401 (the service's API)

# Keep AvaFrame's internal INFO logs from flooding container stdout
logging.getLogger("avaframe").setLevel(logging.WARNING)

SERVICE_VERSION = "avaframe-1"
AVAFRAME_COMMIT = os.environ.get("AVAFRAME_COMMIT", "")


def avaframe_engine(grid: dem.Grid, mask: np.ndarray, run: dict, model) -> tuple[np.ndarray, np.ndarray]:
    """The cells some path reaches (release cells included), and the largest
    energy height in each, as pipeline.Engine has them."""
    out = run_com4flowpy(grid, mask, alpha=run["alpha_deg"], exp=run["exponent"],
                         flux_threshold=model.flux_threshold, max_z_delta=run["max_z_delta_m"])
    counts = out["cell_counts"]
    reached = (counts > 0) | (mask > 0)
    z_delta = np.where(out["z_delta"] > 0, out["z_delta"], 0).astype(np.float32)
    return reached, z_delta


def calculate(body: dict, read_dem=dem.read) -> dict:
    out = pipeline.calculate(body, avaframe_engine, read_dem=read_dem)
    return {"service_version": SERVICE_VERSION, "flowpy_commit": "", "avaframe_commit": AVAFRAME_COMMIT, **out}


def run_com4flowpy(
    grid: dem.Grid,
    release_mask: np.ndarray,
    *,
    alpha: float,
    exp: float,
    flux_threshold: float,
    max_z_delta: float,
) -> dict[str, np.ndarray]:
    """Execute AvaFrame com4FlowPy (Numba) against a dem.Grid and binary release mask."""
    if release_mask.shape != grid.dem.shape:
        raise ValueError(f"release_mask shape {release_mask.shape} != grid shape {grid.dem.shape}")

    with tempfile.TemporaryDirectory(prefix="avaframe_") as tmpdir:
        tmp_root = pathlib.Path(tmpdir)
        # Match AvaFrame's built-in default relative path: ./data/avaParabola
        avadir = tmp_root / "data" / "avaParabola"
        avadir.mkdir(parents=True, exist_ok=True)
        initializeProject.initializeFolderStruct(str(avadir))

        # Write DEM.asc (AAIGrid) and release.tif (GeoTIFF) on the exact same grid
        dem_path = avadir / "Inputs" / "DEM.asc"
        rel_path = avadir / "Inputs" / "REL" / "release.tif"

        _write_asc(dem_path, grid)
        _write_release_tif(rel_path, release_mask, grid)

        prev_cwd = os.getcwd()
        try:
            # chdir to tmp_root so ./data/avaParabola resolves straight to avadir!
            os.chdir(tmp_root)

            cfg = cfgUtils.getModuleConfig(com4FlowPy)
            cfg["GENERAL"]["avalancheDir"] = str(avadir)
            cfg["GENERAL"]["engine"] = "numba"
            cfg["GENERAL"]["alpha"] = str(alpha)
            cfg["GENERAL"]["exp"] = str(exp)
            cfg["GENERAL"]["flux_threshold"] = str(flux_threshold)
            cfg["GENERAL"]["max_z"] = str(max_z_delta)
            cfg["GENERAL"]["tileSize"] = "25000"

            cfg["PATHS"]["useCustomPaths"] = "False"
            cfg["PATHS"]["outputFileFormat"] = ".tif"
            cfg["PATHS"]["outputFiles"] = "zDelta|flux|cellCounts|fpTravelAngleMax"

            runCom4FlowPy.main(cfg=cfg)
        finally:
            os.chdir(prev_cwd)

        # Read peak rasters back into memory before tmpdir cleans up
        peak_dir = avadir / "Outputs" / "com4FlowPy" / "peakFiles"
        return {
            "z_delta": _read_peak(peak_dir, "*_zdelta.tif"),
            "flux": _read_peak(peak_dir, "*_flux.tif"),
            "cell_counts": _read_peak(peak_dir, "*_cellCounts.tif"),
            "fp_travel_angle": _read_peak(peak_dir, "*_fpTravelAngleMax.tif"),
        }


def _write_asc(path: pathlib.Path, grid: dem.Grid) -> None:
    """Write grid.dem to ESRI ASCII Grid (.asc) expected by AvaFrame."""
    rows, cols = grid.dem.shape
    profile = {
        "driver": "AAIGrid",
        "height": rows,
        "width": cols,
        "count": 1,
        "dtype": "float32",
        "transform": grid.transform,
        "nodata": dem.NODATA,
    }
    with rasterio.open(path, "w", **profile) as dst:
        dst.write(grid.dem.astype(np.float32), 1)


def _write_release_tif(path: pathlib.Path, release_mask: np.ndarray, grid: dem.Grid) -> None:
    """Write release raster (1 = release cell, 0 = non-release) matching grid's transform & CRS."""
    rows, cols = grid.dem.shape
    clean = np.where(release_mask > 0, 1.0, 0.0).astype(np.float32)
    profile = {
        "driver": "GTiff",
        "height": rows,
        "width": cols,
        "count": 1,
        "dtype": "float32",
        "crs": grid.crs,
        "transform": grid.transform,
        "nodata": dem.NODATA,
    }
    with rasterio.open(path, "w", **profile) as dst:
        dst.write(clean, 1)


def _read_peak(peak_dir: pathlib.Path, pattern: str) -> np.ndarray:
    matches = list(peak_dir.rglob(pattern))
    if not matches:
        existing = [p.name for p in peak_dir.rglob("*")] if peak_dir.exists() else []
        raise RuntimeError(
            f"com4FlowPy did not write {pattern} in {peak_dir}. "
            f"Files found: {existing}"
        )
    with rasterio.open(matches[0]) as src:
        return src.read(1)
