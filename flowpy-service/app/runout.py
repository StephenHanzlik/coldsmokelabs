"""A route's avalanche paths: the whole calculation, without the web layer."""

from __future__ import annotations

import json
import os
import sys
import time

import numpy as np

from . import dem as demmod
from . import flowpy_run, paths, release, route
from . import model as modelmod
from .terrain import ASPECTS, aspect_index, slope_aspect

SERVICE_VERSION = "1"
FLOWPY_COMMIT = os.environ.get("FLOWPY_COMMIT", "")

DEFAULT_BUFFER_M = 1500.0
MAX_BUFFER_M = 3000.0
MAX_RUNS = 8


class BadRequest(ValueError):
    """The request itself is wrong (a 400)."""


def _log(**fields):
    # One JSON line per run, as the Go backend's telemetry writes them. Never
    # a coordinate.
    print(json.dumps({"msg": "runout", **fields}), file=sys.stdout, flush=True)


# What a run may set for itself, in place of the model's: the energy cap
# (from the problem's size), the release floor (steeper for loose problems),
# and the spread exponent (for wet ones). Ranges as in app/model.py.
_PER_RUN = {
    "max_z_delta_m": (1.0, 500.0),
    "release_slope_min_deg": (15.0, 60.0),
    "exponent": (1.0, 200.0),
}


def check_runs(runs, model) -> list[dict]:
    """Each run's id, alpha angle, aspects, and its own settings (_PER_RUN),
    each the model's when a run leaves it out. The backend sends them with
    each run, since they follow the problem's size and type."""
    if not isinstance(runs, list) or not runs:
        raise BadRequest("runs needs at least one run")
    if len(runs) > MAX_RUNS:
        raise BadRequest(f"at most {MAX_RUNS} runs")
    out, seen = [], set()
    for r in runs:
        rid = str(r.get("id", ""))
        if not rid or rid in seen:
            raise BadRequest("each run needs its own id")
        seen.add(rid)
        alpha = r.get("alpha_deg")
        if not isinstance(alpha, (int, float)) or not 10 <= alpha <= 40:
            raise BadRequest("alpha_deg must be between 10 and 40")
        aspects = r.get("aspects")
        if not isinstance(aspects, list) or not aspects or any(a not in ASPECTS for a in aspects):
            raise BadRequest("aspects must name some of " + ", ".join(ASPECTS))
        run = {"id": rid, "alpha_deg": float(alpha)}
        for k, (lo, hi) in _PER_RUN.items():
            v = r.get(k, getattr(model, k))
            if isinstance(v, bool) or not isinstance(v, (int, float)) or not lo <= v <= hi:
                raise BadRequest(f"{k} must be between {lo:g} and {hi:g}")
            run[k] = float(v)
        if run["release_slope_min_deg"] >= model.release_slope_max_deg:
            raise BadRequest("release_slope_min_deg must be below release_slope_max_deg")
        run["aspects"] = [a for a in ASPECTS if a in aspects]
        out.append(run)
    return out


def calculate(body: dict, read_dem=demmod.read) -> dict:
    started = time.monotonic()
    try:
        lines = route.check_lines(body.get("lines"))
    except route.RouteError as e:
        raise BadRequest(str(e)) from e
    try:
        model = modelmod.parse(body.get("model"))
    except modelmod.ModelError as e:
        raise BadRequest(str(e)) from e
    runs = check_runs(body.get("runs"), model)
    buffer_m = body.get("buffer_m", DEFAULT_BUFFER_M)
    if not isinstance(buffer_m, (int, float)) or not 0 <= buffer_m <= MAX_BUFFER_M:
        raise BadRequest(f"buffer_m must be between 0 and {MAX_BUFFER_M:g}")

    all_pts = np.concatenate(lines)
    crs = route.utm_crs(float(all_pts[:, 0].mean()), float(all_pts[:, 1].mean()))
    samples = route.sample(lines, crs)
    bounds = demmod.window(samples.x, samples.y, float(buffer_m))
    grid = read_dem(bounds, crs)
    dem_read_s = time.monotonic() - started

    slope, aspect = slope_aspect(grid.dem, grid.cell_size, demmod.NODATA)
    aidx = aspect_index(aspect)

    rows, cols = grid.rowcol(samples.x, samples.y)
    inside = (rows >= 0) & (rows < grid.dem.shape[0]) & (cols >= 0) & (cols < grid.dem.shape[1])
    slope_at = np.full(len(rows), np.nan)
    slope_at[inside] = slope[rows[inside], cols[inside]]
    aidx_at = np.full(len(rows), -1, dtype=np.int8)
    aidx_at[inside] = aidx[rows[inside], cols[inside]]

    offsets = release.buffer_offsets(model.track_buffer_m, grid.cell_size)
    rc = release.route_cells(rows, cols, grid.dem.shape)
    rc = release.track_cells(rc, grid.dem.shape, model.track_buffer_m, grid.cell_size)
    rc = rc[grid.dem[rc[:, 0], rc[:, 1]] != demmod.NODATA]

    out_runs = []
    for r in runs:
        t0 = time.monotonic()
        mask = release.release_mask(slope, aidx, r["aspects"], r["release_slope_min_deg"], model.release_slope_max_deg)
        candidates = int(mask.sum())
        # Rule 1: only release cells whose path can reach the track.
        need = release.need_height(grid.dem, rc, r["alpha_deg"], grid.cell_size, r["max_z_delta_m"], demmod.NODATA)
        mask = mask & (need <= release.EPS)
        reached, z_delta = flowpy_run.run(grid.dem, mask, r["alpha_deg"], grid.cell_size, demmod.NODATA,
                                          r["exponent"], model.flux_threshold, r["max_z_delta_m"])
        # Rule 2: only the cells a path can go on from to the track.
        reach = release.toward_route(reached, z_delta, need)
        # Rule 3 (in paths): only the paths that touch the track.
        found = paths.paths(reach, mask, slope, aidx, grid, samples, (rows, cols), r["id"], offsets)
        seconds = round(time.monotonic() - t0, 2)
        out_runs.append({
            "id": r["id"],
            "alpha_deg": r["alpha_deg"],
            "max_z_delta_m": r["max_z_delta_m"],
            "release_slope_min_deg": r["release_slope_min_deg"],
            "exponent": r["exponent"],
            "aspects": r["aspects"],
            "release_cells": int(mask.sum()),
            "seconds": seconds,
            "paths": found,
        })
        _log(event="run", alpha_deg=r["alpha_deg"], max_z_delta_m=r["max_z_delta_m"],
             release_slope_min_deg=r["release_slope_min_deg"], exponent=r["exponent"], aspects=len(r["aspects"]), candidate_cells=candidates,
             release_cells=int(mask.sum()), reached_cells=int(reached.sum()), kept_cells=int(reach.sum()),
             paths=len(found), seconds=seconds)

    total = round(time.monotonic() - started, 2)
    _log(event="done", cells=int(grid.dem.size), runs=len(runs), dem_read_s=round(dem_read_s, 2), seconds=total)
    return {
        "service_version": SERVICE_VERSION,
        "flowpy_commit": FLOWPY_COMMIT,
        "parameters": {
            **model.as_dict(),
            "release_slope_deg": [model.release_slope_min_deg, model.release_slope_max_deg],
            "steep_slope_deg": paths.STEEP_SLOPE,
            "buffer_m": float(buffer_m),
        },
        "dem": {
            "source": demmod.DEM_SOURCE,
            "tiles": grid.tiles,
            "crs": grid.crs.to_string(),
            "cell_size_m": grid.cell_size,
            "rows": int(grid.dem.shape[0]),
            "cols": int(grid.dem.shape[1]),
        },
        "route": {"length_m": round(samples.length_m, 1)},
        "steep": paths.steep_stretches(samples, slope_at, aidx_at),
        "runs": out_runs,
        "seconds": total,
    }
