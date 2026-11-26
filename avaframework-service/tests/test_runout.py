from fastapi.testclient import TestClient

from app.main import app


def bad_request(client, **kwargs):
    r = client.post("/runout", **kwargs)
    assert r.status_code == 400, r.text
    assert r.json()["error"] == "bad_request"
    return r.json()["message"]


def test_http_errors():
    client = TestClient(app)
    assert client.get("/healthz").json() == {"status": "ok"}

    assert bad_request(client, content="nope") == "the body must be JSON"
    assert bad_request(client, json=[1, 2]) == "the body must be a JSON object"
    assert bad_request(client, json={}) == "Request must include 'geometry' or 'lines'"
    assert bad_request(client, json={"lines": [[[0, 0]]]}) == "Each line must have at least 2 coordinate pairs"
    assert bad_request(client, json={"lines": [[[0, 0], [1, 1]]], "alpha": 80}) == "alpha must be between 5 and 60 degrees"
    assert bad_request(client, json={"lines": [[[0, 0], [1, 1]]], "alpha": "steep"}) == (
        "alpha, exponent, flux_threshold, and max_z_delta must be numbers"
    )
