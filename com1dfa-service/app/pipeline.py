"""A route's avalanche paths, from the request to the answer, with the engine
that spreads the paths passed in.

Shared by the path services: the Flow-Py service (flowpy-service/), the
AvaFrame com4FlowPy service (avaframework-service/), and the AvaFrame
com1DFA service (com1dfa-service/), which keep identical copies of this
file and of dem.py, model.py, paths.py, release.py, route.py, and
terrain.py (scripts/check_shared_python.sh, run by `make check-shared`).
Change one copy and copy it to the others.

The request's filters (FILTERS) say which of the rules that keep the answer
to what matters are applied. Every one is on unless the request turns it
off:

  - aspects: release cells only on slopes facing the run's aspects. Off,
    any aspect releases.
  - multi_run: one run per run sent. Off, the runs are merged into one
    (merge_runs): every aspect any of them names, and the settings that
    give the largest paths.
  - reach_release (rule 1): before the engine, only release cells whose
    path can reach the track over the ground between.
  - reach_onward (rule 2): after it, only the cells with the energy to go
    on to the track.
  - reach_track (rule 3): only the paths that touch the track.
"""

from __future__ import annotations

import json
import sys
import time
from typing import Callable

import numpy as np

from . import dem as demmod
from . import model as modelmod
from . import paths, release, route
from .terrain import ASPECTS, aspect_index, slope_aspect

DEFAULT_BUFFER_M = 1500.0
MAX_BUFFER_M = 3000.0
MAX_RUNS = 8

FILTERS = ("aspects", "multi_run", "reach_release", "reach_onward", "reach_track")

# The merged run's id, when multi_run is off.
MERGED_ID = "merged"

# An engine spreads paths from a release mask: (dem grid, release mask, run,
# model) to (the cells some path reaches, release cells included, and the
# largest energy height any path carries in each cell).
Engine = Callable[[demmod.Grid, np.ndarray, dict, modelmod.Model], tuple[np.ndarray, np.ndarray]]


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
        if not isinstance(r, dict):
            raise BadRequest("each run must be an object")
        rid = str(r.get("id", ""))
        if not rid or rid in seen:
            raise BadRequest("each run needs its own id")
        seen.add(rid)
        alpha = r.get("alpha_deg")
        if isinstance(alpha, bool) or not isinstance(alpha, (int, float)) or not 10 <= alpha <= 40:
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


def check_filters(raw) -> dict[str, bool]:
    """The request's filters, each true unless the request sends false."""
    if raw is None:
        return {k: True for k in FILTERS}
    if not isinstance(raw, dict):
        raise BadRequest("filters must be an object")
    unknown = set(raw) - set(FILTERS)
    if unknown:
        raise BadRequest("unknown filters: " + ", ".join(sorted(unknown)))
    out = {}
    for k in FILTERS:
        v = raw.get(k, True)
        if not isinstance(v, bool):
            raise BadRequest(f"filters.{k} must be true or false")
        out[k] = v
    return out


def merge_runs(runs: list[dict]) -> dict:
    """One run in place of several: every aspect any of them names, and of
    each setting the value that gives the largest paths (the lowest alpha
    angle, release floor, and exponent, and the highest energy cap). It
    names the runs it stands for (merged_from), so the backend can tell
    which problems its paths belong to."""
    return {
        "id": MERGED_ID,
        "alpha_deg": min(r["alpha_deg"] for r in runs),
        "max_z_delta_m": max(r["max_z_delta_m"] for r in runs),
        "release_slope_min_deg": min(r["release_slope_min_deg"] for r in runs),
        "exponent": min(r["exponent"] for r in runs),
        "aspects": [a for a in ASPECTS if any(a in r["aspects"] for r in runs)],
        "merged_from": runs,
    }


def calculate(body: dict, engine: Engine, read_dem=demmod.read) -> dict:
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
    filters = check_filters(body.get("filters"))
    buffer_m = body.get("buffer_m", DEFAULT_BUFFER_M)
    if isinstance(buffer_m, bool) or not isinstance(buffer_m, (int, float)) or not 0 <= buffer_m <= MAX_BUFFER_M:
        raise BadRequest(f"buffer_m must be between 0 and {MAX_BUFFER_M:g}")
    if not filters["multi_run"] and len(runs) > 1:
        runs = [merge_runs(runs)]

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
        aspects = r["aspects"] if filters["aspects"] else ASPECTS
        mask = release.release_mask(slope, aidx, aspects, r["release_slope_min_deg"], model.release_slope_max_deg)
        candidates = int(mask.sum())
        need = None
        if filters["reach_release"] or filters["reach_onward"]:
            need = release.need_height(grid.dem, rc, r["alpha_deg"], grid.cell_size, r["max_z_delta_m"], demmod.NODATA)
        # Rule 1: only release cells whose path can reach the track.
        if filters["reach_release"]:
            mask = mask & (need <= release.EPS)
        if mask.any():
            reached, z_delta = engine(grid, mask, r, model)
        else:
            reached, z_delta = np.zeros(grid.dem.shape, dtype=bool), np.zeros(grid.dem.shape, dtype=np.float32)
        # Rule 2: only the cells a path can go on from to the track.
        reach = release.toward_route(reached, z_delta, need) if filters["reach_onward"] else reached
        # Rule 3 (in paths): only the paths that touch the track.
        found = paths.paths(reach, mask, slope, aidx, grid, samples, (rows, cols), r["id"], offsets,
                            touching_only=filters["reach_track"])
        seconds = round(time.monotonic() - t0, 2)
        out = {
            "id": r["id"],
            "alpha_deg": r["alpha_deg"],
            "max_z_delta_m": r["max_z_delta_m"],
            "release_slope_min_deg": r["release_slope_min_deg"],
            "exponent": r["exponent"],
            "aspects": r["aspects"],
            "release_cells": int(mask.sum()),
            "seconds": seconds,
            "paths": found,
        }
        if "merged_from" in r:
            out["merged_from"] = r["merged_from"]
        out_runs.append(out)
        _log(event="run", alpha_deg=r["alpha_deg"], max_z_delta_m=r["max_z_delta_m"],
             release_slope_min_deg=r["release_slope_min_deg"], exponent=r["exponent"], aspects=len(aspects),
             candidate_cells=candidates, release_cells=int(mask.sum()), reached_cells=int(reached.sum()),
             kept_cells=int(reach.sum()), paths=len(found), seconds=seconds,
             filters_off=[k for k, v in filters.items() if not v])

    total = round(time.monotonic() - started, 2)
    _log(event="done", cells=int(grid.dem.size), runs=len(runs), dem_read_s=round(dem_read_s, 2), seconds=total)
    return {
        "parameters": {
            **model.as_dict(),
            "release_slope_deg": [model.release_slope_min_deg, model.release_slope_max_deg],
            "steep_slope_deg": paths.STEEP_SLOPE,
            "buffer_m": float(buffer_m),
            "filters": filters,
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
