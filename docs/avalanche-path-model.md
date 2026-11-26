# The Vertex engine: how it works, its parameters, and what to improve

The Vertex engine is the avalanche path model: a product of its own,
separate from Buddy Check, which is one of its clients
(`docs/roadmap.md`, "Who we build for"). Its page in the app is Vertex
(`#/vertex`). It has two engines: Flow-Py (below) and AvaFrame's
com4FlowPy (`avaframework-service/`), picked by Vertex's Engine switch.

The planned route's avalanche paths come from Flow-Py, run in its own
Python container (`flowpy-service/`), called by the Go backend
(`backend/internal/runout`, `internal/httpapi/route_runout.go` and
`vertex.go`), and shown on Vertex
(`frontend/src/pages/VertexPage.tsx`). Plan had its own panel
until Vertex replaced it; the trip endpoints remain, unused by the
app. This note covers the
Python side in depth: what each piece does, what the map's three layers
are and which plan inputs move them, the model's parameters, where the time
goes, and the improvements worth making. For the API contract and
how to run it, see `flowpy-service/README.md`. For the reader-facing
version (the alpha angle, Flow-Py's background, and the model's limits,
with an interactive energy-line figure), see TN-01 in the app
(`#/technical-notes/tn-01`, `frontend/src/pages/TechnicalNotesPage.tsx`),
shown only to the accounts that get the check.

## The stack at a glance

```
browser (Vertex)
  └─ POST/GET /api/vertex/run                      Go backend
       ├─ route, problems, exposure, and settings from the request
       │  (the trip endpoints, /api/trips/{id}/routes/planned/runout,
       │   read them from trip_routes and the Plan draft; no screen calls them now)
       ├─ internal/runout: problems → runs (aspects + alpha), input hash
       ├─ background job, one at a time, result in memory
       │  (route_runouts for a trip's run)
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
      cells whose path could reach a route cell, by Flow-Py's own energy
      rule over the ground between. Flow-Py moves a path to a neighbour
      only while `min(z_delta + z_cell − z_next − step × tan(alpha),
      max_z_delta)` stays above 0, from `z_delta = 0` at the release.
      `need_height` works back from the route cells (a Bellman-Ford over
      the grid, all cells and eight neighbours a pass) to the least energy
      height a path needs at each cell; a release cell is kept where that
      is 0. Flow-Py also stops paths for reasons the filter leaves out
      (flux threshold, persistence), so the filter never drops a cell
      whose avalanche could reach the route, and no crossing is lost.
      Flow-Py skips a start cell that an earlier path ran over, so a cell
      that a dropped cell's path used to hide now runs its own path, which
      can add a crossing (none did on Red Lady Bowl). A ridge between, a slope that drains
      away, or a rise the speed cap can't clear drops the cell; a straight
      energy line from release to route kept all of those. On Red Lady
      Bowl at alpha 20 it keeps 3,324 of 56,183 candidates (the straight
      line kept 5,437), in 2 to 4 seconds.
   3. **Flow-Py** (`flowpy_run.py`): write the DEM and the release mask as
      `.npy` files, call `flow_core.calculation`, read back `res_count`
      (paths through each cell) and `res_z_delta` (the largest energy
      height any path carried in each cell). Count > 0 is "an avalanche
      can reach here."
   4. **Trim** (`release.py`, `toward_route`): keep a reached cell only
      where its energy height is at least the height `need_height` says a
      path there needs to go on to the track. This drops the parts of a
      path that can't come back to the track: a crest cell's flow down the
      far side, the runout past the track, and a slide that stops short.
      Every track cell has need 0, so every crossing stays.
   5. **Paths** (`paths.py`): label the trimmed cells into 8-connected
      areas (`scipy.ndimage.label`), keep only the areas that touch the
      track, polygonize each (`rasterio.features`), simplify to 5 m, and
      record the steepest release slope, the release aspects, the area,
      and the crossings: runs of route samples with one of the area's
      cells within the track buffer.

   **The track** is the route's cells and every cell whose centre is
   within the track buffer (10 m by default) plus half a cell of them: on
   the 10 m grid, the eight neighbours. It stands in for a GPS track's
   error, a skin track's width, and kick turns. The filter, the trim, and
   the crossings all aim at the track, not the bare line.
6. **Steep stretches** (`paths.py`): runs of route samples on 30°+
   slopes, joined across gaps of 15 m or less, with the steepest slope and
   the aspects of the steep samples.
7. **Answer** about 50 to 100 KB of JSON, and log one line per run and one
   per request (cell counts and seconds, never coordinates).

## What the map shows

The runs come from the plan (`NewPlan` in `internal/runout/runout.go`):

- **One run per avalanche problem** that has a type and at least one cell
  on its rose: the problem's aspects, at the alpha angle and energy cap of
  its size class (see Parameters). A problem that would make the same run
  as another (the same aspects, alpha, and cap) shares it.
- **No run over general steep terrain.** There used to be one, on every
  aspect at 23°, drawn in a paler red so a plan with no problems still
  showed paths. It was dropped (November 2026) so a check answers one
  question: where the problems the plan names could reach the track. A
  plan with no problem has nothing to run, and the trip endpoint answers
  409. Vertex takes up to 8 problems, one run each, and draws each as its
  own map layer. Its filters (`app/pipeline.py`) can turn off the aspect
  rule, merge the runs into one, or turn off each of the three reach
  rules, to show what each removes. They're a tuning aid: a trip's run
  sends no filters, so every rule stays on.

Each path in the answer is matched back to the problems its run stands for
(`MatchRuns` in `rules.go`), and the map's key reads:

| Key | What it is | Drawn |
|---|---|---|
| Path from the problem's start zones | A polygon from a problem's run: start cells on that problem's aspects only, run out at its size's alpha and energy cap. | Red (`RUNOUT_RED`), fill 0.38. |
| Route on a 30°+ slope | Not Flow-Py at all: each steep stretch, where the route's own 5 m samples sit on slopes of 30° or more, joined across gaps of 15 m or less, with the steepest slope and the aspects faced there. The service always answers them (they cost nothing); the playground draws and lists them only when its toggle is on, which it isn't by default. | Orange line (`RUNOUT_STEEP`) on the route. |

(`frontend/src/map/useRunoutLayers.ts`.)

### Which inputs move it

| Input | What it changes |
|---|---|
| Problem aspects (the rose's cells) | Which start cells the problem's run uses: more aspects, more red paths. Bands do nothing yet: `NE:ALP` counts as NE at every elevation, since the app has no treeline elevations. |
| Problem size | The size class, D1 to D5 (`SizeClass` in `runout.go`): the largest size named, rounded up, so "D1.5" is D2 and "D2-D3" is D3; no size is D2. The class picks the run's alpha and energy cap, so a larger avalanche runs farther and faster. |
| Problem type | "Persistent" anywhere in it (persistent or deep persistent slab) runs one class larger, up to D5: a buried weak layer fails over a wider area than the surface suggests. "Loose" (dry or wet loose) raises the release floor to 35°: loose snow seldom starts on gentler slopes. "Wet" (wet loose or wet slab) raises the spread exponent to 12: wet snow is slow and dense and keeps to gullies and the fall line. Wet loose gets both. Storm slabs, wind slabs, cornices, and glide change nothing. |
| Alpha | The run-out length, and the main control on how far paths reach: from a 500 m drop the energy line meets the ground about 1,370 m out at 20° and about 1,180 m at 23°. A lower alpha also keeps more start cells through the reach filter, since more of them can reach the route. |
| Energy cap | The speed cap, v = √(2gz). A small cap stops a path where the terrain flattens, well before the alpha alone would. |
| The route | The DEM window (the route plus the 1.5 km margin), the route cells the reach filter tests against, the crossings, and the steep stretches. Moving the route changes all three layers. |
| Terrain exposure (avoid, limited, or committing) | Nothing on the map. It only changes a trip's findings (`rules.go`), applied on every read, so it never starts a new run. The playground has none: it judges as "avoid", so every crossing is flagged. |
| Danger rating, likelihood, and timing | Nothing: the model doesn't read them. |

Everything else (the 30° to 60° release range, the margin, the cell size,
and Flow-Py's spread settings) is the same for every problem; see
Parameters.

### What it can't see

- Features smaller than the 10 m grid resolves: cornices, rollovers, and
  gullies narrower than about 20 m.
- Forest. A forested 35° slope counts as a start zone, and trees don't
  shorten a runout.
- Snow. The model is terrain only: the problems choose aspects and an
  alpha, and nothing about the snowpack enters the calculation.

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

   The loop also records each cell's highest energy, highest flux, and a
   count of paths through it. Only the count is used.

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
| Release slope | 30° to 60°; 35° to 60° for loose problems, sent with each run | `app/model.py`, `backend/internal/runout/model.go` | Which cells can start an avalanche. | 35° as the floor removes many start cells, and misses slabs on 30° to 35°. |
| Alpha | By size class: D1 30°, D2 27°, D3 23°, D4 and D5 20° | `backend/internal/runout/model.go` | Run-out length: an avalanche reaches about drop ÷ tan(alpha), so 2.75 × the drop at 20°, 2.36 × at 23°, 2.14 × at 25° (Flow-Py's GUI default). | Lower is slower: longer paths. On Red Lady Bowl the 20° run cost as much as the 23° run with fewer start cells. |
| Exponent `exp` | 8; 12 for wet problems, sent with each run | `app/model.py`, `backend/internal/runout/model.go` | Lateral spread. Higher hugs the fall line; lower fans out. 8 is Flow-Py's avalanche value. | Higher is faster. |
| Flux threshold | 0.0003 | `app/model.py` | The smallest share of an avalanche still followed: the thin fringes of each path. | Probably the biggest lever. 0.001 to 0.003 trims the fringes and keeps the core. |
| Max energy height | By size class: D1 10 m (14 m/s), D2 18 m (19 m/s), D3 50 m (31 m/s), D4 and D5 270 m (73 m/s); sent with each run | `backend/internal/runout/model.go` | A speed cap, v = √(2gz). At 270 m it's seldom reached; 10 m to 20 m let a modeled D1 to D2 slide reach the track on Red Lady Bowl, and 5 m stopped it short. | Lower is faster: shorter paths, and the reach filter drops more. |
| Track buffer | 10 m either side | `app/model.py` | How close a path must come to cross the route. | Wider keeps more start cells. |
| Margin | 1,500 m | `backend/internal/runout/runout.go` | How far from the route to look for start zones. | Small, because of the reach filter. |
| Cell size | 10 m | `app/dem.py` | Detail. | 20 m is about 8× faster and loses small slopes. |
| Steep stretch | 30°+ | `app/paths.py` | What counts as the route itself in avalanche terrain. | None. |
| Simplify | 5 m | `app/paths.py` | Polygon detail in the answer. | None; smaller answers. |

The defaults live twice, and must agree: `DefaultModel` in
`backend/internal/runout/model.go` (with the alpha angles and margin) and
`app/model.py` in the service (with the ranges it accepts). The backend
sends every setting with each request, so a stored result says what it was
run with. Any change to a default, or to the runs Go builds, must bump
`ModelVersion` in `backend/internal/runout/runout.go` so stored results run
again.

**Trying settings out.** The accounts in `RUNOUT_TUNERS` (the backend's
environment; `gnarls_von_powderborne` on Innovate, unset in production, and
`*`, every account, in Compose and `make dev-backend`) get Vertex
(`#/vertex`): the model on the Route planner's route,
with no trip. Every setting in the table above but cell size, steep
stretch, and simplify is a slider there, from smaller paths to larger
ones, and the problems and terrain exposure are set on the page too. Each
run sends all of it (`POST /api/vertex/run`); the backend keeps
each tester's last run in memory only. A trip's own run still takes a
tuner's settings through its POST, keeps what it used
(`route_runouts.model`), and says so in its answer (`model` and
`default_model`), though no screen calls the trip endpoints now.

## Settings still to decide

The defaults are a first pass, and tying them to the plan wants more
thought before anyone else sees the check:

- **Avalanche size.** The forecast's destructive size now sets each
  problem's alpha angle and energy cap (November 2026). The values are
  a first guess, uncalibrated: D1 10 m and 30°, D2 18 m and 27°, D3
  50 m and 23°, D4 and D5 270 m and 20°. They want calibrating against
  observed avalanches with known sizes and runouts, and D5 its own values.
- **Problem type.** Persistent slabs run one size larger, loose problems
  start from 35°, and wet problems spread at exponent 12 (November 2026).
  The wet exponent is the least certain: wet snow keeps to gullies, which
  argues for a higher exponent, but it can also fan out on a flat apron,
  which argues for a lower one. Compare it against wet debris on known
  paths. Wet slush flows can also run far at low angles, which the alpha
  by size doesn't capture.
- **The risk profile.** Each terrain exposure might want its own margin
  of safety. "Some" (limited) in particular may want a wider track buffer
  than 10 m, so that a path that stops close to the track still counts,
  while "Committing" could keep the narrow one.
- **A thin snowpack.** Early in the season the ground holds the snow;
  a higher release floor (35°, say) stands in for that today, but snow
  depth from a nearby SNOTEL station could set it.
- **Who sets them.** Today only `RUNOUT_TUNERS` can change them, for
  testing. If the settings ever follow the plan instead, the tuning panel
  stays a testing tool.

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
4. **The terrain run** is gone (see What the map shows). If a plan that
   says "No avalanche terrain" needs to see paths no problem names, bring
   it back as its own question, not as a second overlay.
5. **Parallel runs** on a bigger container (standard-3 or -4): each
   problem's run on its own core, so a check takes as long as its slowest
   run.
6. **Model questions for later:** treeline elevations so bands count; a
   forest layer; per-band alpha; and whether 30° is the right release
   floor for every problem.
7. **A forest layer.** The pinned commit has none: `flow_core.calculation`'s
   docstring lists a forest input, but nothing reads one. The upstream
   repo's `forest_friction` and `foreste_detrainment` branches have one
   (about 60 lines in `flow_class.py`): each cell carries a forest value
   from 0 to 1, which adds 2° to 10° to the alpha angle, more for slow
   flow and less for fast, plus an optional detrainment of flux.
   AvaFrame's `com4FlowPy` carries the same method, with its settings in
   its config. The plan is to move to com4FlowPy, which brings forest with
   it, rather than port those lines onto the fork:
   `docs/com4flowpy-plan.md`.
