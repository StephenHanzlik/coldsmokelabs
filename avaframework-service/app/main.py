from __future__ import annotations

import asyncio
from fastapi import FastAPI, Request
from fastapi.concurrency import run_in_threadpool
from fastapi.responses import JSONResponse

from . import cores, dem, runout

# Before any run: com4FlowPy's process count (AVAFRAME_NCPU, see cores.py).
cores.pin_from_env()

app = FastAPI(title="AvaFrame runout", docs_url=None, redoc_url=None, openapi_url=None)
_one_at_a_time = asyncio.Semaphore(1)

@app.get("/healthz")
def healthz():
    return {"status": "ok"}

@app.post("/runout")
async def post_runout(request: Request):
    try:
        body = await request.json()
    except ValueError:
        return JSONResponse({"error": "bad_request", "message": "the body must be JSON"}, status_code=400)
    if not isinstance(body, dict):
        return JSONResponse({"error": "bad_request", "message": "the body must be a JSON object"}, status_code=400)

    async with _one_at_a_time:
        try:
            result = await run_in_threadpool(runout.calculate, body)
        except runout.BadRequest as e:
            return JSONResponse({"error": "bad_request", "message": str(e)}, status_code=400)
        except dem.TooLargeError as e:
            return JSONResponse({"error": "too_large", "message": str(e)}, status_code=422)
        except dem.NoElevationError as e:
            return JSONResponse({"error": "no_elevation_data", "message": str(e)}, status_code=422)
    return result
