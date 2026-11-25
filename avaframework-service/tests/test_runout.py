import pytest
from fastapi.testclient import TestClient

# from app import model as modelmod
from app import runout
from app.main import app
# from tests.conftest import BUFFER_M

# A route 200 m long, east to west, on flat ground at 3,000 m. From 60 m
# north of it, the ground rises northward at 38 degrees: a south-facing
# slope above the route, about 265 m high in a 400 m margin. At alpha 23 an
# avalanche from its top runs about 285 m past the toe; at 40 it stops on
# the slope. Small, because Flow-Py is slow.
# LON, LAT = -107.0, 38.9
# SLOPE_DEG = 38.0
# TOE_M = 60.0
BUFFER_M = 400.0

ALL = ["N", "NE", "E", "SE", "S", "SW", "W", "NW"]


# def calc(line, reader, runs):
#     return runout.calculate({"lines": [line], "runs": runs, "buffer_m": BUFFER_M}, read_dem=reader)

def test_http_errors():
    client = TestClient(app)
    assert client.get("/healthz").json() == {"status": "ok"}
    r = client.post("/runout", content="nope")
    assert r.status_code == 400
    r = client.post("/runout", json={"lines": [[[0, 0]]], "runs": [{"id": "a", "alpha_deg": 23, "aspects": ["N"]}]})
    assert r.status_code == 400 and r.json()["error"] == "bad_request" and r.json()["message"] == "Request must include a 'geometry' or 'route' GeoJSON object"

# def calc_model(line, reader, model):
#     return runout.calculate({"lines": [line], "runs": [{"id": "a", "alpha_deg": 23, "aspects": ["S"]}],
#                              "buffer_m": BUFFER_M, "model": model}, read_dem=reader)
