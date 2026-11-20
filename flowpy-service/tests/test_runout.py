import pytest
from fastapi.testclient import TestClient

from app import model as modelmod
from app import runout
from app.main import app
from tests.conftest import BUFFER_M

ALL = ["N", "NE", "E", "SE", "S", "SW", "W", "NW"]


def calc(line, reader, runs):
    return runout.calculate({"lines": [line], "runs": runs, "buffer_m": BUFFER_M}, read_dem=reader)


def test_south_facing_slope_runs_over_the_route(slope_above_route):
    line, reader = slope_above_route
    out = calc(line, reader, [
        {"id": "baseline", "alpha_deg": 23, "aspects": ALL},
        {"id": "north", "alpha_deg": 20, "aspects": ["N", "NE", "NW"]},
        {"id": "short", "alpha_deg": 40, "aspects": ["S"]},
    ])
    runs = {r["id"]: r for r in out["runs"]}

    base = runs["baseline"]
    assert base["release_cells"] > 0
    crossing = [p for p in base["paths"] if p["crossings"]]
    assert crossing, "the slope's avalanches should reach the route"
    p = crossing[0]
    assert p["release_aspects"] == ["S"]
    assert 37 < p["max_release_slope_deg"] < 39
    assert p["geometry"]["type"] in ("Polygon", "MultiPolygon")
    # The path covers the whole 200 m route.
    assert p["crossings"][0]["from_m"] == 0
    assert p["crossings"][-1]["to_m"] == pytest.approx(out["route"]["length_m"], abs=1)

    # Nothing faces north, so nothing releases.
    assert runs["north"]["release_cells"] == 0 and runs["north"]["paths"] == []
    # At 40 degrees an avalanche from this slope stops before the toe, so
    # no release cell is kept.
    assert runs["short"]["release_cells"] == 0

    # The route is flat: no steep stretches.
    assert out["steep"] == []
    assert out["dem"]["cell_size_m"] == 10.0


def test_bad_runs_are_refused():
    for runs in ([], [{"id": "a", "alpha_deg": 5, "aspects": ["N"]}], [{"id": "a", "alpha_deg": 23, "aspects": ["UP"]}],
                 [{"id": "a", "alpha_deg": 23, "aspects": ["N"]}] * 2,
                 [{"id": "a", "alpha_deg": 23, "aspects": ["N"], "max_z_delta_m": 0}],
                 [{"id": "a", "alpha_deg": 23, "aspects": ["N"], "exponent": 0}],
                 [{"id": "a", "alpha_deg": 23, "aspects": ["N"], "release_slope_min_deg": 60}]):
        with pytest.raises(runout.BadRequest):
            runout.check_runs(runs, modelmod.DEFAULT)


def test_each_run_takes_its_own_energy_cap(slope_above_route):
    line, reader = slope_above_route
    out = calc(line, reader, [
        {"id": "default", "alpha_deg": 23, "aspects": ["S"]},
        {"id": "small", "alpha_deg": 23, "aspects": ["S"], "max_z_delta_m": 10},
    ])
    runs = {r["id"]: r for r in out["runs"]}
    assert runs["default"]["max_z_delta_m"] == 270
    assert runs["small"]["max_z_delta_m"] == 10
    # A lower cap can only keep fewer release cells: some paths can no
    # longer carry the energy to reach the route.
    assert runs["small"]["release_cells"] <= runs["default"]["release_cells"]


def test_each_run_takes_its_own_release_floor_and_exponent(slope_above_route):
    line, reader = slope_above_route
    out = calc(line, reader, [
        {"id": "default", "alpha_deg": 23, "aspects": ["S"]},
        # The slope is about 38 degrees: a 40 degree floor releases nothing.
        {"id": "loose", "alpha_deg": 23, "aspects": ["S"], "release_slope_min_deg": 40},
        {"id": "wet", "alpha_deg": 23, "aspects": ["S"], "exponent": 12},
    ])
    runs = {r["id"]: r for r in out["runs"]}
    assert runs["default"]["release_slope_min_deg"] == 30 and runs["default"]["exponent"] == 8
    assert runs["default"]["release_cells"] > 0
    assert runs["loose"]["release_cells"] == 0
    assert runs["wet"]["exponent"] == 12 and runs["wet"]["paths"]


def test_http_errors():
    client = TestClient(app)
    assert client.get("/healthz").json() == {"status": "ok"}
    r = client.post("/runout", content="nope")
    assert r.status_code == 400
    r = client.post("/runout", json={"lines": [[[0, 0]]], "runs": [{"id": "a", "alpha_deg": 23, "aspects": ["N"]}]})
    assert r.status_code == 400 and r.json()["error"] == "bad_request"


def test_model_settings_are_checked_and_echoed(slope_above_route):
    line, reader = slope_above_route
    with pytest.raises(runout.BadRequest):
        calc_model(line, reader, {"exponent": 0})
    with pytest.raises(runout.BadRequest):
        calc_model(line, reader, {"release_slope_min_deg": 50, "release_slope_max_deg": 40})
    with pytest.raises(runout.BadRequest):
        calc_model(line, reader, {"speed": 3})
    # A release range that leaves out the 38 degree slope releases nothing.
    out = calc_model(line, reader, {"release_slope_min_deg": 40, "track_buffer_m": 0})
    assert out["runs"][0]["release_cells"] == 0
    assert out["parameters"]["release_slope_min_deg"] == 40
    assert out["parameters"]["track_buffer_m"] == 0
    assert out["parameters"]["exponent"] == 8


def calc_model(line, reader, model):
    return runout.calculate({"lines": [line], "runs": [{"id": "a", "alpha_deg": 23, "aspects": ["S"]}],
                             "buffer_m": BUFFER_M, "model": model}, read_dem=reader)
