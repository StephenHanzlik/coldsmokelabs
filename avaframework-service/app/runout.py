from __future__ import annotations

import logging
import pathlib
import tempfile

import numpy as np
import rasterio
from avaframe.com4FlowPy import com4FlowPy
from avaframe.in3Utils import cfgUtils, initializeProject

from . import dem

# Keep AvaFrame's internal INFO logs from flooding container stdout
logging.getLogger("avaframe").setLevel(logging.WARNING)


class BadRequest(Exception):
    """Raised when the JSON payload is missing required fields or has invalid bounds."""


def calculate(body: dict) -> dict:
    """Validate request parameters, run com4FlowPy (Numba), and return serialized runout outputs."""
    # 1. Validate Flow-Py physics parameters
    try:
        alpha = float(body.get("alpha", 25.0))
        exp = float(body.get("exp", 8.0))
        flux_threshold = float(body.get("flux_threshold", 0.003))
        max_z_delta = float(body.get("max_z_delta", 270.0))
    except (TypeError, ValueError) as exc:
        raise BadRequest("alpha, exp, flux_threshold, and max_z_delta must be numbers") from exc

    if not (5.0 <= alpha <= 60.0):
        raise BadRequest("alpha must be between 5 and 60 degrees")
    if exp <= 0:
        raise BadRequest("exp must be positive")
    if flux_threshold < 0:
        raise BadRequest("flux_threshold must be non-negative")
    if max_z_delta <= 0:
        raise BadRequest("max_z_delta must be positive")

    # 2. Fetch cropped DEM and build binary release mask using your existing route/dem pipeline
    grid, release_mask = _prepare_grid_and_release(body)

    # Short-circuit if no cells meet the release criteria (e.g., flat terrain)
    if not np.any(release_mask > 0):
        empty = np.zeros_like(grid.dem, dtype=np.float32)
        return _build_response(
            {
                "z_delta": empty,
                "flux": empty,
                "cell_counts": empty,
                "fp_travel_angle": empty,
            },
            grid,
        )

    # 3. Execute AvaFrame com4FlowPy with Numba acceleration
    outputs = run_com4flowpy(
        grid=grid,
        release_mask=release_mask,
        alpha=alpha,
        exp=exp,
        flux_threshold=flux_threshold,
        max_z_delta=max_z_delta,
    )

    # 4. Serialize output rasters into your existing response payload
    return _build_response(outputs, grid)


def run_com4flowpy(
    grid: dem.Grid,
    release_mask: np.ndarray,
    *,
    alpha: float = 25.0,
    exp: float = 8.0,
    flux_threshold: float = 0.003,
    max_z_delta: float = 270.0,
) -> dict[str, np.ndarray]:
    """Execute AvaFrame com4FlowPy (Numba) against a dem.Grid and binary release mask."""
    if release_mask.shape != grid.dem.shape:
        raise ValueError(f"release_mask shape {release_mask.shape} != grid shape {grid.dem.shape}")

    with tempfile.TemporaryDirectory(prefix="avaframe_") as tmpdir:
        avadir = pathlib.Path(tmpdir)
        initializeProject.createNewAvalancheDir(str(avadir))

        # Write DEM.asc (AAIGrid) and release.tif (GeoTIFF) on the exact same grid
        dem_path = avadir / "Inputs" / "DEM.asc"
        rel_path = avadir / "Inputs" / "REL" / "release.tif"

        _write_asc(dem_path, grid)
        _write_release_tif(rel_path, release_mask, grid)

        # Load default com4FlowPy config and override for single-vCPU Numba execution
        cfg = cfgUtils.getModuleConfig(com4FlowPy)
        cfg["GENERAL"]["avalancheDir"] = str(avadir)
        cfg["GENERAL"]["nCPU"] = "1"

        cfg["com4FlowPy_INPUT"]["engine"] = "numba"
        cfg["com4FlowPy_INPUT"]["releaseScenario"] = "release.tif"
        cfg["com4FlowPy_INPUT"]["alpha"] = str(alpha)
        cfg["com4FlowPy_INPUT"]["exp"] = str(exp)
        cfg["com4FlowPy_INPUT"]["fluxLim"] = str(flux_threshold)
        cfg["com4FlowPy_INPUT"]["zLim"] = str(max_z_delta)
        # Keep the entire window (max 2000x2000 cells) in 1 tile to avoid pickling overhead
        cfg["com4FlowPy_INPUT"]["maxTileSize"] = "10000"

        com4FlowPy.com4FlowPyMain(cfg)

        # Read peak rasters back into memory before tmpdir cleans up
        peak_dir = avadir / "Outputs" / "com4FlowPy" / "peakFiles"
        return {
            "z_delta": _read_peak(peak_dir, "*_z_delta.tif"),
            "flux": _read_peak(peak_dir, "*_flux.tif"),
            "cell_counts": _read_peak(peak_dir, "*_cell_counts.tif"),
            "fp_travel_angle": _read_peak(peak_dir, "*_FP_travel_angle.tif"),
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
    matches = list(peak_dir.glob(pattern))
    if not matches:
        raise RuntimeError(f"com4FlowPy did not write {pattern} in {peak_dir}")
    with rasterio.open(matches[0]) as src:
        return src.read(1)


def _prepare_grid_and_release(body: dict) -> tuple[dem.Grid, np.ndarray]:
    """Plug in your existing route parsing, dem.window(), dem.read(), and slope release mask."""
    raise NotImplementedError("Wire in your existing route -> dem.read() -> release_mask logic")


def _build_response(outputs: dict[str, np.ndarray], grid: dem.Grid) -> dict:
    """Plug in your existing raster-to-JSON / GeoJSON response formatter."""
    raise NotImplementedError("Wire in your existing response serialization logic")
