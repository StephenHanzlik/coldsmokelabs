from fastapi.testclient import TestClient

from app import runout
from app.main import app
from tests.conftest import BUFFER_M


def bad_request(client, **kwargs):
    r = client.post("/runout", **kwargs)
    assert r.status_code == 400, r.text
    assert r.json()["error"] == "bad_request"
    return r.json()["message"]


def test_http_errors():
    client = TestClient(app)
    assert client.get("/healthz").json() == {"status": "ok"}

    run = {"id": "a", "alpha_deg": 23, "aspects": ["N"]}
    assert bad_request(client, content="nope") == "the body must be JSON"
    assert bad_request(client, json=[1, 2]) == "the body must be a JSON object"
    bad_request(client, json={"lines": [[[0, 0]]], "runs": [run]})
    bad_request(client, json={"lines": [[[-107, 38.9], [-107.01, 38.9]]], "runs": []})
    assert bad_request(client, json={"lines": [[[-107, 38.9], [-107.01, 38.9]]], "runs": [run],
                                     "filters": {"aspect": False}}) == "unknown filters: aspect"


def test_com4flowpy_runs_over_the_route(slope_above_route):
    line, reader = slope_above_route
    out = runout.calculate({"lines": [line], "runs": [{"id": "a", "alpha_deg": 23, "aspects": ["S"]}],
                            "buffer_m": BUFFER_M}, read_dem=reader)
    assert out["service_version"] == runout.SERVICE_VERSION
    run = out["runs"][0]
    assert run["release_cells"] > 0
    crossing = [p for p in run["paths"] if p["crossings"]]
    assert crossing, "the slope's avalanches should reach the route"
    assert crossing[0]["release_aspects"] == ["S"]
    assert crossing[0]["geometry"]["type"] in ("Polygon", "MultiPolygon")
    assert out["steep"] == []
