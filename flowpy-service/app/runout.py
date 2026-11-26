"""A route's avalanche paths with Flow-Py: the shared pipeline (pipeline.py)
with Flow-Py as its engine, without the web layer."""

from __future__ import annotations

import os

from . import dem as demmod
from . import flowpy_run
from .pipeline import BadRequest, check_runs  # noqa: F401 (the service's API)
from . import pipeline

SERVICE_VERSION = "1"
FLOWPY_COMMIT = os.environ.get("FLOWPY_COMMIT", "")


def flowpy_engine(grid, mask, run, model):
    return flowpy_run.run(grid.dem, mask, run["alpha_deg"], grid.cell_size, demmod.NODATA,
                          run["exponent"], model.flux_threshold, run["max_z_delta_m"])


def calculate(body: dict, read_dem=demmod.read) -> dict:
    out = pipeline.calculate(body, flowpy_engine, read_dem=read_dem)
    return {"service_version": SERVICE_VERSION, "flowpy_commit": FLOWPY_COMMIT, **out}
