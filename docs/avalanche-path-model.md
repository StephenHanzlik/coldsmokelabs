# Avalanche path model: how it works, its parameters, and what to improve

The planned route's avalanche paths come from Flow-Py, run in its own
Python container (`flowpy-service/`), called by the Go backend
(`backend/internal/runout`, `internal/httpapi/route_runout.go`), and shown in
Plan (`frontend/src/components/RunoutCheck.tsx`). This note covers the
Python side in depth: what each piece does, the model's parameters, where
the time goes, and the improvements worth making. For the API contract and
how to run it, see `flowpy-service/README.md`.

## The stack at a glance

```
browser (Plan → Avalanche paths)
  └─ POST/GET /api/trips/{id}/routes/planned/runout       Go backend
       ├─ reads the planned route (trip_routes) and the Plan draft
       ├─ internal/runout: problems → runs (aspects + alpha), input hash
       ├─ background job, one at a time, result in route_runouts
       └─ POST http://flowpy.internal/runout ─┐          (Worker intercept)
                                              ▼
                               flowpy-service (FastAPI, one CPU)
                                 app/main.py      HTTP, one request at a time
                                 app/runout.py    the pipeline below
                                 app/route.py     lines → UTM, 5 m samples, distances
                                 app/dem.py       3DEP COG window → 10 m UTM grid
                                 app/terrain.py   slope, aspect, 8 sectors
                                 app/release.py   release masks, reach filter
                                 app/flowpy_run.py  calls Flow-Py's core
                                 app/paths.py     polygons, crossings, steep stretches
                               /opt/flowpy        flow_core.py + flow_class.py
                                                  (the fork at 27ad81d, GPL-3.0,
                                                   copied in at image build)
```

The exposure rules (which findings are flags, warnings, or nothing) live in
Go (`internal/runout/rules.go`) and are applied every time a result is read.
The Python service never sees the plan, only geometry and runs.

## The pipeline, step by step (`app/runout.py`)

1. **Check the request.** Lines of `[lon, lat]`, up to 8 runs (each an id,
   an alpha angle of 10° to 40°, and some of the 8 aspects), and a margin
   (default 1,500 m, at most 3,000 m).
2. **Sample the route** (`route.py`). Pick the UTM zone at the route's
   mean longitude, project the lines, and place a sample every 5 m (half a
   cell, so no crossed cell is skipped). Distances are haversine on the
   browser's earth radius, along each line with no distance across a gap
   between lines, so `from_m` and `to_m` land on Plan's route profile.
3. **Read the DEM** (`dem.py`). The window is the samples' bounding box
   plus the margin, snapped to 10 m, capped at 400 km². The 3DEP 1/3
   arc-second tiles under it (named for their north-west corner, `n39w108`)
   are opened over HTTPS; GDAL reads only the 512 × 512 blocks the window
   needs. Each tile is warped (bilinear) into one 10 m UTM grid. A missing
   tile is skipped; a window more than half empty is refused
   (`no_elevation_data`). Typical cost: about 1 second.
4. **Slope and aspect** (`terrain.py`). Central differences
   (`numpy.gradient`) on the grid. Aspect is the downhill direction,
   clockwise from grid north, binned into N, NE, ... NW. Cells next to
   missing data get NaN. Grid north is a degree or two off true north,
   well inside one 45° sector.
5. **For each run:**
   1. **Release mask** (`release.py`): slope between 30° and 60° and
      facing one of the run's aspects. Elevation bands are not used.
   2. **Reach filter** (`release.py`, `reachable`): keep only release
      cells that could reach some route cell under the run's energy line:
      `z_release − z_route ≥ distance × tan(alpha) − slack`. Flow-Py's path
      is never shorter than the straight line, so this never drops a cell
      whose avalanche could reach the route. On Red Lady Bowl it kept 3,067
      of 56,183 candidates.
   3. **Flow-Py** (`flowpy_run.py`): write the DEM and the release mask as
      `.npy` files, call `flow_core.calculation`, read back `res_count`
      (paths through each cell). Count > 0 is "an avalanche can reach
      here."
   4. **Paths** (`paths.py`): label the reached cells into 8-connected
      areas (`scipy.ndimage.label`), polygonize each (`rasterio.features`),
      simplify to 5 m, and record the steepest release slope, the release
      aspects, the area, and the crossings: runs of route samples inside
      the area.
6. **Steep stretches** (`paths.py`): runs of route samples on 30°+
   slopes, joined across gaps of 15 m or less, with the steepest slope and
   the aspects of the steep samples.
7. **Answer** about 50 to 100 KB of JSON, and log one line per run and one
   per request (cell counts and seconds, never coordinates).

## Inside Flow-Py's loop

`flow_core.calculation` (in the fork) runs one path at a time:

1. **Order the start cells**, highest first (`get_start_idx`). Our wrapper
   swaps in a NumPy sort that gives the same order; the original looped
   over every release cell in Python after every path.
2. **Follow one avalanche.** The path is a growing list of cells, starting
   with the start cell (flux 1.0, energy 0). For each cell in turn,
   `Cell.calc_distribution` (`flow_class.py`) does:

   | Step | Method | What it does |
   |---|---|---|
   | Energy | `calc_z_delta` | For each of the 8 neighbours: energy height = the cell's energy + the drop to it − step length × tan(alpha), clamped to 0 … `max_z_delta`. This is the energy line; alpha sets how far it reaches. |
   | Inertia | `calc_persistence` | Favours carrying on in the direction the flow came from, weighted by the parents' energy; no flow back into a parent. The start cell and its first neighbours have no direction yet. |
   | Steepness | `calc_tanbeta` | Weights each neighbour by how steeply it lies below, raised to the power `exp`, and normalized. |
   | Share the flux | `calc_distribution` | Splits the cell's flux by inertia × steepness. Shares under `flux_threshold` are dropped and their flux goes to the others. |
   | Next cells | the loop | A neighbour already on the path gets the extra flux and the higher energy; a new one becomes a new `Cell`. |

3. **Absorb start cells.** Any start cell this path reached is removed
   from the start list: its avalanche counts as part of this one. Then the
   next-highest start cell begins.

### Where the time goes

Each path cell is a Python object with about 30 NumPy calls on 3 × 3
arrays. NumPy's fixed cost per call (a few microseconds) is nearly all of
it: about 0.3 ms per cell. A run takes roughly 650,000 cell steps on Red
Lady Bowl, more than the 285,000 cells in the window, because paths overlap
and each counts on its own. The "already on the path?" check also scans
the list.

| Red Lady Bowl plan (7.5 km, 5 × 5.6 km window) | Start cells kept | Paths (crossing) | Time on one core |
|---|---|---|---|
| All steep terrain, 23° | 3,067 of 56,183 | 10 (6) | 199 s |
| Persistent slab on N, NE, and E, 20° | 1,933 of 31,256 | 5 (2) | 188 s |
| DEM read | | | about 1 s |

## Parameters

| Parameter | Now | Where | What it changes | Speed |
|---|---|---|---|---|
| Release slope | 30° to 60° | `app/release.py` | Which cells can start an avalanche. | 35° as the floor removes many start cells, and misses slabs on 30° to 35°. |
| Alpha | 20° for persistent and deep persistent slabs or size 3 and up; 23° otherwise; 23° for the terrain run | `backend/internal/runout/runout.go` | Run-out length: an avalanche reaches about drop ÷ tan(alpha), so 2.75 × the drop at 20°, 2.36 × at 23°, 2.14 × at 25° (Flow-Py's GUI default). | Lower is slower: longer paths. |
| Exponent `exp` | 8 | `app/flowpy_run.py` | Lateral spread. Higher hugs the fall line; lower fans out. 8 is Flow-Py's avalanche value. | Higher is faster. |
| Flux threshold | 0.0003 | `app/flowpy_run.py` | The smallest share of an avalanche still followed: the thin fringes of each path. | Probably the biggest lever. 0.001 to 0.003 trims the fringes and keeps the core. |
| Max energy height | 270 m (about 73 m/s) | `app/flowpy_run.py` | A speed cap; seldom reached on slopes this size. | Little. |
| Margin | 1,500 m | `backend/internal/runout/runout.go` | How far from the route to look for start zones. | Small, because of the reach filter. |
| Cell size | 10 m | `app/dem.py` | Detail. | 20 m is about 8× faster and loses small slopes. |
| Steep stretch | 30°+ | `app/paths.py` | What counts as the route itself in avalanche terrain. | None. |
| Simplify | 5 m | `app/paths.py` | Polygon detail in the answer. | None; smaller answers. |

Any change to these, or to the runs Go builds, must bump
`ModelVersion` in `backend/internal/runout/runout.go` so stored results run
again.

## Improvements, in the order worth doing

1. **A parameter sweep** on Red Lady Bowl: `exp` at 8 and 12, and
   `flux_threshold` at 0.0003, 0.001, and 0.003. Record time, path area,
   and crossings against today's settings, and look at the paths side by
   side. Cheapest way to learn what each setting costs and buys.
2. **A faster cell loop** in the fork, same model: keep the path in plain
   arrays, do the 3 × 3 maths as a loop over 8 numbers compiled with numba,
   replace the list scan with a lookup grid, and drop the parent links and
   travel-angle grids we don't read. Expected 20 to 100×. Prove it with a
   test that compares the reached cells (exactly) and flux and energy (to
   rounding) against the original `flow_core.py` on the made-up slope and
   on Red Lady Bowl.
3. **Stop a path once it can't reach the route.** Before following a
   neighbour, test `z + energy ≥ min over route cells of (z_route + d ×
   tan alpha)`, precomputed as one grid per run. Every cell from the start
   zone to the route, and every crossing, stays exactly the same; the drawn
   path ends shortly past the route. Cheap to add inside the faster loop,
   or now as a `Cell` subclass from the wrapper. Probably 2 to 4× on its
   own.
4. **The terrain run** stays: it's how a plan that says "No avalanche
   terrain" shows paths it would cross. It could be skipped for "Some" and
   "Committing," whose rules don't read it, at the cost of a new check if
   the exposure later changes to "No avalanche terrain."
5. **Parallel runs** on a bigger container (standard-3 or -4): each
   problem's run on its own core, so a check takes as long as its slowest
   run.
6. **Model questions for later:** treeline elevations so bands count; a
   forest layer (Flow-Py supports one, and forest shortens runout); per-band
   alpha; and whether 30° is the right release floor for every problem.
