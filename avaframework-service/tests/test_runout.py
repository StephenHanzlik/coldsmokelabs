import pytest
from fastapi.testclient import TestClient

from app import model as modelmod
from app import runout
from app.main import app
from tests.conftest import BUFFER_M

ALL = ["N", "NE", "E", "SE", "S", "SW", "W", "NW"]


def calc(line, reader, runs):
    return runout.calculate({"lines": [line], "runs": runs, "buffer_m": BUFFER_M}, read_dem=reader)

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
