import numpy as np
import pytest
from fastapi.testclient import TestClient

from app import dfa, runout
from app.main import app
from tests.conftest import BUFFER_M

# Short simulations: the slope's avalanche reaches the route in well under a
# minute of simulated time.
QUICK = {"t_end_s": 60}


def bad_request(client, **kwargs):
    r = client.post("/runout", **kwargs)
    assert r.status_code == 400, r.text
    assert r.json()["error"] == "bad_request"
    return r.json()["message"]


def test_http_errors():
    client = TestClient(app)
    assert client.get("/healthz").json() == {"status": "ok"}

    line = [[-107, 38.9], [-107.01, 38.9]]
    run = {"id": "a", "alpha_deg": 23, "aspects": ["N"]}
    assert bad_request(client, content="nope") == "the body must be JSON"
    assert bad_request(client, json=[1, 2]) == "the body must be a JSON object"
    bad_request(client, json={"lines": [[[0, 0]]], "runs": [run]})
    assert bad_request(client, json={"lines": [line], "runs": [run], "dfa": {"mu": 3}}) == \
        "dfa.mu must be between 0.01 and 1"
    assert bad_request(client, json={"lines": [line], "runs": [run], "dfa": {"entrainment": True}}) == \
        "unknown dfa settings: entrainment"


def test_dfa_settings_are_checked():
    assert dfa.parse(None) == dfa.DEFAULT
    assert dfa.parse({"friction_model": "Voellmy", "xsi": 2000}).xsi == 2000
    for bad in ([], {"friction_model": "wetSnow"}, {"t_end_s": 5}, {"release_thickness_m": True}):
        with pytest.raises(dfa.DFAError):
            dfa.parse(bad)


def test_module_config_carries_the_settings():
    s = dfa.parse({"friction_model": "Voellmy", "mu": 0.2, "xsi": 1500, "stop_energy_pct": 5})
    g = runout.module_config(s, 10.0)["GENERAL"]
    assert (g["frictModel"], g["muvoellmy"], g["xsivoellmy"]) == ("Voellmy", "0.2", "1500.0")
    assert (g["stopCrit"], g["meshCellSize"], g["simTypeList"]) == ("0.05", "10.0", "null")


def test_release_keeps_off_the_edge():
    release = np.ones((20, 20), dtype=bool)
    valid = np.ones((20, 20), dtype=bool)
    valid[10, 10] = False
    kept = runout.inside_edge(release, valid, cells=2)
    assert not kept[:2].any() and not kept[-2:].any() and not kept[:, :2].any() and not kept[:, -2:].any()
    assert kept[2, 2] and not kept[9, 9] and not kept[12, 12] and kept[13, 13]


def test_com1dfa_runs_over_the_route(slope_above_route):
    line, reader = slope_above_route
    out = runout.calculate({"lines": [line], "runs": [{"id": "a", "alpha_deg": 23, "aspects": ["S"]}],
                            "buffer_m": BUFFER_M, "dfa": QUICK}, read_dem=reader)
    assert out["service_version"] == runout.SERVICE_VERSION
    assert out["parameters"]["dfa"] == {**dfa.DEFAULT.as_dict(), **QUICK}
    run = out["runs"][0]
    assert run["release_cells"] > 0
    crossing = [p for p in run["paths"] if p["crossings"]]
    assert crossing, "the slope's avalanche should reach the route"
    assert crossing[0]["release_aspects"] == ["S"]
    assert crossing[0]["geometry"]["type"] in ("Polygon", "MultiPolygon")
    assert out["steep"] == []


def test_a_run_with_no_release_skips_com1dfa(slope_above_route):
    line, reader = slope_above_route
    # The slope faces south: a north run has nothing to release.
    out = runout.calculate({"lines": [line], "runs": [{"id": "n", "alpha_deg": 23, "aspects": ["N"]}],
                            "buffer_m": BUFFER_M, "dfa": QUICK}, read_dem=reader)
    assert out["runs"][0]["release_cells"] == 0
    assert out["runs"][0]["paths"] == []
