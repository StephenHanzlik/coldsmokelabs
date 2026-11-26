"""The request's filters (app/pipeline.py), through this service's engine.

Shared: avaframework-service/tests has the same file, and runs it with
com4FlowPy in place of Flow-Py (scripts/check_shared_python.sh).
"""

import pytest

from app import pipeline, runout
from tests.conftest import BUFFER_M

ALL = ["N", "NE", "E", "SE", "S", "SW", "W", "NW"]
ON = {k: True for k in pipeline.FILTERS}


def calc(line, reader, runs, **filters):
    body = {"lines": [line], "runs": runs, "buffer_m": BUFFER_M}
    if filters:
        body["filters"] = filters
    return runout.calculate(body, read_dem=reader)


def test_filters_are_checked_and_echoed(slope_above_route):
    for bad in ([], {"speed": True}, {"aspects": "yes"}, {"multi_run": 1}):
        with pytest.raises(runout.BadRequest):
            pipeline.check_filters(bad)
    assert pipeline.check_filters(None) == ON
    assert pipeline.check_filters({"aspects": False}) == {**ON, "aspects": False}

    line, reader = slope_above_route
    out = calc(line, reader, [{"id": "a", "alpha_deg": 23, "aspects": ["S"]}])
    assert out["parameters"]["filters"] == ON


def test_aspects_off_releases_every_aspect(slope_above_route):
    line, reader = slope_above_route
    # The slope faces south: a north run releases nothing.
    on = calc(line, reader, [{"id": "n", "alpha_deg": 23, "aspects": ["N"]}])
    assert on["runs"][0]["release_cells"] == 0
    off = calc(line, reader, [{"id": "n", "alpha_deg": 23, "aspects": ["N"]}], aspects=False)
    run = off["runs"][0]
    assert run["release_cells"] > 0
    # The run still says what it was asked.
    assert run["aspects"] == ["N"]
    assert any(p["crossings"] for p in run["paths"])
    assert run["paths"][0]["release_aspects"] == ["S"]


def test_multi_run_off_merges_the_runs(slope_above_route):
    line, reader = slope_above_route
    runs = [
        {"id": "p1", "alpha_deg": 23, "aspects": ["S"], "max_z_delta_m": 200},
        {"id": "p2", "alpha_deg": 30, "aspects": ["N", "SE"], "exponent": 12, "release_slope_min_deg": 35},
    ]
    on = calc(line, reader, runs)
    assert [r["id"] for r in on["runs"]] == ["p1", "p2"]
    assert all("merged_from" not in r for r in on["runs"])

    off = calc(line, reader, runs, multi_run=False)
    assert len(off["runs"]) == 1
    merged = off["runs"][0]
    assert merged["id"] == pipeline.MERGED_ID
    assert merged["aspects"] == ["N", "SE", "S"]
    assert (merged["alpha_deg"], merged["max_z_delta_m"], merged["release_slope_min_deg"], merged["exponent"]) == (
        23, 270, 30, 8)
    assert [r["id"] for r in merged["merged_from"]] == ["p1", "p2"]
    assert merged["paths"] and merged["paths"][0]["id"].startswith(pipeline.MERGED_ID + "-")

    # One run has nothing to merge.
    one = calc(line, reader, runs[:1], multi_run=False)
    assert one["runs"][0]["id"] == "p1"


def test_reach_release_off_keeps_cells_that_cant_reach(slope_above_route):
    line, reader = slope_above_route
    # At 40 degrees an avalanche stops on the slope, short of the route.
    short = [{"id": "short", "alpha_deg": 40, "aspects": ["S"]}]
    assert calc(line, reader, short)["runs"][0]["release_cells"] == 0
    off = calc(line, reader, short, reach_release=False)
    assert off["runs"][0]["release_cells"] > 0
    # Their paths still don't touch the track, so rule 3 drops them.
    assert off["runs"][0]["paths"] == []

    # Rule 2 trims all of their flow too, since none of it can go on to the
    # track. With rules 2 and 3 off as well, the paths that miss the route
    # are answered, with no crossings.
    assert calc(line, reader, short, reach_release=False, reach_track=False)["runs"][0]["paths"] == []
    every = calc(line, reader, short, reach_release=False, reach_onward=False, reach_track=False)
    found = every["runs"][0]["paths"]
    assert found and all(p["crossings"] == [] for p in found)


def test_reach_onward_off_keeps_the_runout_past_the_route(slope_above_route):
    line, reader = slope_above_route
    # At alpha 23 the path runs on past the route; rule 2 trims what lies
    # beyond the track.
    runs = [{"id": "a", "alpha_deg": 23, "aspects": ["S"]}]
    on = calc(line, reader, runs)["runs"][0]["paths"]
    off = calc(line, reader, runs, reach_onward=False)["runs"][0]["paths"]
    assert on and off
    assert sum(p["area_m2"] for p in off) > sum(p["area_m2"] for p in on)
