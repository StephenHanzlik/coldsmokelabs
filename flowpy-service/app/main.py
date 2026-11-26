"""The HTTP layer: POST /runout and GET /healthz.

Only the Go backend calls this, through the Worker (cloudflare/src/index.ts),
so there's no auth here and the container has no public address. One run
at a time: a run is CPU-bound, and the container has one CPU's worth.
"""

from __future__ import annotations

import threading

from fastapi import FastAPI, Request
from fastapi.concurrency import run_in_threadpool
from fastapi.responses import JSONResponse

from . import dem, runout

app = FastAPI(title="Flow-Py runout", docs_url=None, redoc_url=None, openapi_url=None)
# consider using asyncio.Semaphore for better thread safety
# semaphore will "queue" the thread lock requests in memory instead of allocating a thread to it
# line this does.  Fast API uses a JS event loop type approach and has 40 threads to allocate
# if our upstream ever stopped using semaphore we could get overloaded
_one_at_a_time = threading.Lock()


@app.get("/healthz")
def healthz():
    return {"status": "ok"}


def _calculate(body):
    with _one_at_a_time:
        return runout.calculate(body)


@app.post("/runout")
async def post_runout(request: Request):
    try:
        body = await request.json()
    except ValueError:
        return JSONResponse({"error": "bad_request", "message": "the body must be JSON"}, status_code=400)
    if not isinstance(body, dict):
        return JSONResponse({"error": "bad_request", "message": "the body must be a JSON object"}, status_code=400)
    try:
        result = await run_in_threadpool(_calculate, body)
    except runout.BadRequest as e:
        return JSONResponse({"error": "bad_request", "message": str(e)}, status_code=400)
    except dem.TooLargeError as e:
        return JSONResponse({"error": "too_large", "message": str(e)}, status_code=422)
    except dem.NoElevationError as e:
        return JSONResponse({"error": "no_elevation_data", "message": str(e)}, status_code=422)
    return result
