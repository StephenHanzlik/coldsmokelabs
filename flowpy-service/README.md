# Flow-Py runout service

Finds the avalanche paths that reach a planned route. The Go backend calls
it (`backend/internal/runout`); nothing else does. It's a small FastAPI app
around [Flow-Py](https://github.com/StephenHanzlik/FlowPy) (GPL-3.0, see
`NOTICE.md`), run as its own container: a Cloudflare Container beside the
backend in production, a Compose service locally.

## What a run does

1. Takes the route's lines (lon, lat) and a list of runs. Each run is an
   alpha angle, an energy cap (`max_z_delta_m`), and the aspects an
   avalanche can start on. The backend makes one run for each distinct
   avalanche problem in the plan, with the alpha and cap of the problem's
   size; there's no run over general steep terrain.
2. Reads the 10 m USGS 3DEP DEM over the route's bounding box plus 1.5 km
   (overhead start zones), by HTTP range requests into the public 1 x 1
   degree COGs, warped onto a 10 m grid in the route's UTM zone.
3. Computes slope and aspect. A run's release cells are 30° to 60° and face
   one of its aspects. Elevation bands aren't used yet.
4. Drops the release cells whose avalanche can't reach the route
   (`app/release.py`). The check follows Flow-Py's own energy rule over
   the ground between, under the speed cap: working back from the route,
   it finds the least energy height a path needs at each cell, and keeps
   a release cell only where that is 0. A ridge, a slope that drains away
   from the route, or a rise that the capped speed can't clear drops the
   cell. On Red Lady Bowl at alpha 20 it keeps 3,324 of 56,183 cells (a
   straight energy line kept 5,437), and those cells are almost all the
   cost. The check itself takes 2 to 4 seconds. "The route" here is the
   track: its cells and those within the track buffer (10 m by default).
5. Runs Flow-Py's core (`flow_core.calculation`) on the window, then
   trims the cells its paths reach to those with the energy to go on to
   the track (no flow over the far side of a crest, no runout past the
   track, nothing that stops short).
6. Polygonizes what's left, one polygon per connected area, keeps only
   the areas that touch the track, and simplifies them to 5 m. Each path
   records its steepest release slope, its release aspects, and where the
   route crosses it.
7. Samples slope and aspect every 5 m along the route, and reports the
   stretches of 30° or more.

The backend applies the plan's terrain exposure rules to the answer. This
service doesn't know the plan.

## API

`POST /runout`

```json
{
  "lines": [[[-107.023111, 38.868446], [-107.024313, 38.868579]]],
  "runs": [
    {"id": "p1", "alpha_deg": 23, "max_z_delta_m": 50, "aspects": ["N","NE","E"]}
  ],
  "buffer_m": 1500,
  "model": {"track_buffer_m": 10}
}
```

A run's `max_z_delta_m`, `release_slope_min_deg`, and `exponent` are
optional, and fall back to the model's. The backend sends all three: the
energy cap from the problem's size, a 35° floor for a loose problem, and
exponent 12 for a wet one.
`model` is optional, and so is each setting in it: `exponent`,
`flux_threshold`, `max_z_delta_m`, `release_slope_min_deg`,
`release_slope_max_deg`, and `track_buffer_m` (`app/model.py` has the
defaults and the ranges; anything else is a 400). The backend always sends
all of them, and the answer's `parameters` echo what was used.

Answers `200` with `dem` (source, tiles, grid), `route.length_m`, `steep`
(stretches of the route on 30°+ slopes, with their aspects and a line), and
`runs[].paths` (each a GeoJSON polygon in lon/lat with
`max_release_slope_deg`, `release_aspects`, `area_m2`, and `crossings`).
Distances are along the route in metres, haversine, as the app's route
profile measures them. Errors: `400 bad_request`, `422 too_large` (over 400
km² with the margin), and `422 no_elevation_data` (outside 3DEP).

`GET /healthz` answers `{"status": "ok"}`.

The service runs one request at a time and has no auth: it has no public
address. In production the backend reaches it as `http://flowpy.internal`,
which the Worker hands to the container (`cloudflare/src/index.ts`).

## Running it

- `make dev-flowpy` serves it on :8001 for `make dev-backend`. `make up`
  runs it with the rest of the stack.
- `make flowpy-test` builds the image's test stage, which runs `pytest`. A
  made-up slope stands in for 3DEP, so the tests need no network. Flow-Py
  itself is slow, so they take a few minutes.

## Speed

Flow-Py is pure Python: every path cell is a Python object with a few dozen
small NumPy operations, about 0.3 ms each. A run's time grows with the area
its paths cover. Measured on one core with the Red Lady Bowl sample plan
(7.5 km, a 5 x 5.6 km window):

| Run                                  | Release cells kept | Paths (crossing) | Time  |
| ------------------------------------ | ------------------ | ---------------- | ----- |
| All steep terrain, 23°               | 3,067 of 56,183    | 10 (6)           | 199 s |
| Persistent slab on N, NE, and E, 20° | 1,933 of 31,256    | 5 (2)            | 188 s |

Together they took 6.5 minutes, the 3DEP read about 1 s, and the answer
was 79 KB. Each problem adds a run, so a plan with three problems can take
12 minutes or more. The container is `standard-2` (one vCPU), and the
backend gives a request 30 minutes.

`flowpy_run.py` already replaces Flow-Py's start-cell sort, which looped
over every release cell after each path, with a NumPy one that gives the
same order. The next speed-up belongs in the fork's `Cell` class.

## Parameters

| Parameter            | Default     | Where                       |
| -------------------- | ----------- | --------------------------- |
| Release slope        | 30° to 60° (35° floor for loose, per run) | `app/model.py` |
| Steep route stretch  | 30° or more | `app/paths.py`              |
| Alpha                | 30° to 20°, by size | backend `internal/runout` |
| Exponent             | 8 (12 for wet, per run) | `app/model.py` |
| Flux threshold       | 0.0003      | `app/model.py`              |
| Max energy height    | 10 m to 270 m, by size, per run | backend `internal/runout` (270 m in `app/model.py` for a run without one) |
| Track buffer         | 10 m        | `app/model.py`              |
| Margin               | 1,500 m     | backend `internal/runout`   |
| Cell size            | 10 m        | `app/dem.py`                |

Change a default here and in the backend's `DefaultModel`
(`internal/runout/model.go`), and bump `ModelVersion` in
`backend/internal/runout/runout.go` so stored results are run again.
