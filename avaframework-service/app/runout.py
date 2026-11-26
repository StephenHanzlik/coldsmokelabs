from __future__ import annotations

import configparser
import logging
import pathlib
import tempfile

import pyproj
from rasterio.features import shapes
from shapely.geometry import shape, mapping
from shapely.ops import transform as shapely_transform, unary_union

from rasterio.features import rasterize
from shapely.geometry import shape
from shapely.ops import transform as shapely_transform
import pyproj

import numpy as np
import rasterio
from avaframe.com4FlowPy import com4FlowPy
from avaframe.in3Utils import cfgUtils
from avaframe import runCom4FlowPy

import math
from typing import Callable, NamedTuple
import numpy as np
import pyproj
from rasterio.crs import CRS
from rasterio.features import rasterize
from shapely.geometry import shape, MultiLineString, LineString
from shapely.geometry.base import BaseGeometry
from shapely.ops import transform as shapely_transform

from avaframe.com4FlowPy import com4FlowPy
from avaframe.in3Utils import cfgUtils, initializeProject

import os

from . import dem

# Keep AvaFrame's internal INFO logs from flooding container stdout
logging.getLogger("avaframe").setLevel(logging.WARNING)


class BadRequest(Exception):
    """Raised when the JSON payload is missing required fields or has invalid bounds."""

class ModelParameters(NamedTuple):
    alpha: float
    exponent: float
    flux_threshold: float
    max_z_delta: float

def calculate(body: dict, read_dem: Callable[[tuple[float, float, float, float], CRS], dem.Grid] = dem.read) -> dict:
    """Validate request parameters, run com4FlowPy (Numba), and return serialized runout outputs."""

    alpha, exp, flux_threshold, max_z_delta = _validate_runout_model_params(body)

    # # 2. Fetch cropped DEM and build binary release mask using your existing route/dem pipeline
    grid, release_mask = _prepare_grid_and_release(body, read_dem=read_dem)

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

def _validate_runout_model_params(body) -> ModelParameters:
    try:
        alpha = float(body.get("alpha", 25.0))
        exponent = float(body.get("exp", 8.0))
        flux_threshold = float(body.get("flux_threshold", 0.003))
        max_z_delta = float(body.get("max_z_delta", 270.0))
    except (TypeError, ValueError) as exc:
        raise BadRequest("alpha, exponent, flux_threshold, and max_z_delta must be numbers") from exc

    if not (5.0 <= alpha <= 60.0):
        raise BadRequest("alpha must be between 5 and 60 degrees")
    if exponent <= 0:
        raise BadRequest("exp must be positive")
    if flux_threshold < 0:
        raise BadRequest("flux_threshold must be non-negative")
    if max_z_delta <= 0:
        raise BadRequest("max_z_delta must be positive")

    return ModelParameters(alpha=alpha, exponent=exponent, flux_threshold=flux_threshold, max_z_delta=max_z_delta)

def _convert_raw_geojson_to_geometric_shape(body) -> BaseGeometry:
    # TODO: do we want to only accept certain shapes for processing?
    """
    Geometric Shape in the WGS 84 format.  Attaches a full toolkit of geometric methods and 
    converts lat, long to degrees.
      
    WGS 84 (World Geodetic System 1984) is the global reference coordinate system and 
    geodetic datum used by the Global Positioning System (GPS).  It represents locations on Earth 
    using latitude, longitude, and ellipsoidal height
    """
    if "geometry" in body and body["geometry"] is not None:
        try:
            wgs84_geom = shape(body["geometry"])
        except Exception as exc:
            raise BadRequest("Invalid GeoJSON geometry") from exc
    elif "lines" in body and body["lines"]:
        try:    
            lines = body["lines"]
            if any(len(line) < 2 for line in lines):
                raise BadRequest("Each line must have at least 2 coordinate pairs")
            wgs84_geom = (
                LineString(lines[0]) if len(lines) == 1 else MultiLineString(lines)
            )
        except BadRequest:
            raise
        except Exception as exc:
            raise BadRequest("Invalid 'lines' coordinates") from exc
    else:
        raise BadRequest("Request must include 'geometry' or 'lines'")

    return wgs84_geom

def _get_local_utm_crs_for_geometry(geometry: BaseGeometry) -> pyproj.CRS:
    """
    Figures out which map grid Coordinate Reference System (CRS) to use based on location. Finds the right Universal Transverse Mercator (UTM) zone code for your shape's location 
    and returns a CRS identifier (e.g. EPSG:32613 for Colorado). CRS defines what a pair of x, y numbers actually mean on earth.  It pairs a "datum" (which models earths shape and anchors
    the coordinate grid) with a "coordinate system" (which defines axes, units, and wether coordinates are angular or flat).

    EPSG:4326 is a complete CRS definition.  

    Datum (WGS 84): Defines the mathematical model of Earth's shape (the WGS 84 reference ellipsoid) and anchors its center to Earth's mass.

    Coordinate System (Ellpsodial 2D): Defines the axes, order, units -- specifically geodetic latitude (North/South, -90° to +90°) and 
    geodetic longitude (East/West, -180° to +180°) measured in degrees.
    """
    centroid = geometry.centroid
    return _utm_crs_for_lonlat(centroid.x, centroid.y)

def _project_wgs84_geometric_shape_to_local_utm(wqs84_geometry, utm_crs) -> BaseGeometry:
    """
    Universal Transverse Mercator (UTM) is a projected Coordinate Reference System (CRS) framework.  Coordinates measure horizontal position in meters using
    a flat 2D grid divided into 60 north-south zones, each 6° of longitude wide.  Instead of stretching one map projection across the entire globe,
    which causes heavy distortion, UTM applies a local projection tailed to a narrow strip so distances, areas, and shapes stay accurate in that zone.
    """
    project_to_utm = pyproj.Transformer.from_crs(
        "EPSG:4326", utm_crs, always_xy=True
    ).transform
    return shapely_transform(project_to_utm, wqs84_geometry)

def _extract_utm_bounds_arrays(utm_geom: BaseGeometry) -> tuple[np.ndarray, np.ndarray]:
    """Return (x_coords, y_coords) 1D float64 arrays from a UTM geometry's bounds."""
    minx, miny, maxx, maxy = utm_geom.bounds
    x_coords = np.array([minx, maxx], dtype=np.float64)
    y_coords = np.array([miny, maxy], dtype=np.float64)
    return x_coords, y_coords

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
            cfg["GENERAL"]["nCPU"] = "1"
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

def _utm_crs_for_lonlat(lon: float, lat: float) -> CRS:
    """Compute the WGS84 UTM CRS for a given longitude and latitude."""
    zone = int(math.floor((lon + 180.0) / 6.0)) + 1
    epsg = 32600 + zone if lat >= 0 else 32700 + zone
    return CRS.from_epsg(epsg)

# def _prepare_grid_and_release(body: dict) -> tuple[dem.Grid, np.ndarray]:
#     """Plug in your existing route parsing, dem.window(), dem.read(), and slope release mask."""
#     raise NotImplementedError("Wire in your existing route -> dem.read() -> release_mask logic")
def _prepare_grid_and_release(body: dict, read_dem: Callable[[tuple[float, float, float, float], CRS], dem.Grid] = dem.read,) -> tuple[dem.Grid, np.ndarray]:
    """Parse route geometry, read cropped DEM window, and build binary release mask."""

    wgs84_geom = _convert_raw_geojson_to_geometric_shape(body)

    if wgs84_geom.is_empty:
        raise BadRequest("Geometry cannot be empty")

    utm_crs = _get_local_utm_crs_for_geometry(wgs84_geom)
    utm_geom = _project_wgs84_geometric_shape_to_local_utm(wgs84_geom, utm_crs)

    # Pad bounding box to allow room for avalanche runout (e.g., 1,500m)
    # TODO: should we remove this from the request body?  Seems like it is an internal implementaion detail and no part of 
    # the contract with Cold Smoke Labs.  Should probably just come from config
    runout_pad_m = float(body.get("runout_pad_m", 1500.0))

    # 3. Compute snapped window and fetch/warp 3DEP DEM (or call mock reader in tests)
    try:
        bounds = dem.window(*_extract_utm_bounds_arrays(utm_geom), buffer_m=runout_pad_m)
        grid = read_dem(bounds, utm_crs)
    except (dem.TooLargeError, dem.NoElevationError) as exc:
        raise BadRequest(str(exc)) from exc

    if grid.dem.size == 0 or grid.dem.shape[0] > 2000 or grid.dem.shape[1] > 2000:
        raise BadRequest("Requested window is empty or exceeds maximum 2000x2000 cell limit")

    # 4. Build binary release mask (e.g., buffer route centerline + filter by steepness).
    # The release zone defaults to the whole 1.5 km margin, so slopes above the
    # route release too, not only those beside the track.
    release_buffer_m = float(body.get("release_buffer_m", 1500.0))
    min_slope_deg = float(body.get("min_slope", 28.0))
    max_slope_deg = float(body.get("max_slope", 60.0))

    release_zone = utm_geom.buffer(release_buffer_m)
    zone_mask = rasterize(
        [(release_zone, 1)],
        out_shape=grid.dem.shape,
        transform=grid.transform,
        fill=0,
        dtype=np.uint8,
    )

    # Mask NODATA (-9999.0) before computing gradient so edges don't create fake cliffs
    elev = np.where(grid.dem == dem.NODATA, np.nan, grid.dem)
    dy, dx = np.gradient(elev, grid.cell_size)
    slope_deg = np.degrees(np.arctan(np.hypot(dx, dy)))

    # Combine spatial buffer with valid terrain slope and non-NaN elevation
    valid_dem = ~np.isnan(elev)
    release_mask = (
        (zone_mask == 1)
        & valid_dem
        & (slope_deg >= min_slope_deg)
        & (slope_deg <= max_slope_deg)
    ).astype(np.uint8)

    # 5. Fail fast if no valid release cells exist
    if not np.any(release_mask):
        raise BadRequest("No valid avalanche release terrain found along the specified route")

    return grid, release_mask


def _build_response(outputs: dict[str, np.ndarray], grid: dem.Grid) -> dict:
    """Serialize com4FlowPy peak rasters into a WGS84 GeoJSON response."""
    z_delta = outputs["z_delta"]
    flux = outputs["flux"]

    # Clean NoData values (-9999) so summary stats aren't skewed
    valid_z = np.where((z_delta == dem.NODATA) | (z_delta < 0), 0.0, z_delta)
    valid_flux = np.where((flux == dem.NODATA) | (flux < 0), 0.0, flux)

    runout_mask = (valid_z > 0).astype(np.uint8)
    features = []

    if np.any(runout_mask):
        # Extract contiguous polygon(s) in UTM meters
        utm_polys = [
            shape(geom)
            for geom, val in shapes(runout_mask, mask=(runout_mask == 1), transform=grid.transform)
            if val == 1
        ]
        merged_utm = unary_union(utm_polys)

        # Reproject back to WGS84 (EPSG:4326) for web maps
        to_wgs84 = pyproj.Transformer.from_crs(grid.crs, "EPSG:4326", always_xy=True).transform
        merged_wgs84 = shapely_transform(to_wgs84, merged_utm)

        features.append({
            "type": "Feature",
            "geometry": mapping(merged_wgs84),
            "properties": {
                "max_z_delta": float(np.max(valid_z)),
                "max_flux": float(np.max(valid_flux)),
                "runout_area_m2": float(np.sum(runout_mask) * (grid.cell_size ** 2)),
            },
        })

    return {
        "type": "FeatureCollection",
        "features": features,
        "summary": {
            "max_z_delta": float(np.max(valid_z)),
            "max_flux": float(np.max(valid_flux)),
            "cell_count": int(np.sum(runout_mask)),
            "tiles": grid.tiles,
        },
    }
