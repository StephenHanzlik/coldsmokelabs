# Observer calibration: observed avalanches and batch sweeps

Written November 2026. A plan, not built yet. It turns the roadmap's
Phase 2 (validation data) into a product of its own: a workspace where
professional observers (forecasters, patrollers, guides, and trained
observers) record avalanches they saw, and background sweeps find the
model settings that reproduce them. The Observer mockup on
`feat/observer-workbench` (`#/observer`, mock mode only) shows the
screens; this document is the data and the compute behind them.

## Why, and what changes

The Vertex engine's settings are a first guess. Its per-size alpha angles
and energy caps (`DefaultModel`, `alpha_dN`) and com1DFA's friction
defaults come from European Alpine work, mostly on large paths (D3 to D4).
Nothing in the app checks them against North American avalanches.
Observers who map a release and its debris, and dig a pit beside it, give
exactly the cases Phase 2 asks for: an outline, a release area, a size, a
problem type, a date, and the snowpack.

The order of work changes to match:

1. **Now:** the Plan, Tour, and Reflect logbook, as launched.
2. **Next:** the Observer workspace and its sweeps (this plan).
3. **Later:** route checks for tourers (the path check and Buddy Check's
   data checks), once the sweeps have calibrated the settings.

**Vertex stays as it is.** It's already off in production
(`RUNOUT_ENABLED`) and limited to `RUNOUT_TUNERS` on Innovate. Nothing
here adds to it, and no route check reaches tourers before the roadmap's
Phase 4 gate.

**The slope method comes first.** Calibrating on the service's
`np.gradient` slopes and then fixing the kernel (roadmap, "Known issue")
would bake the gap into the settings. Phase 1, step 2 (Horn in both
places, with a cross-check test) is the first step below.

## Calibrate by size class, not by event

One event's best-fitting run is noise: a sweep can always find a set that
fits one outline. What sets a default is how well **one parameter set**
fits **every event of a size class** (every D2, say), and how that holds
up as the season adds events. So:

- Every event's sweep runs the same grid of parameter sets for its engine
  (a `calibration_grids` row), so each set has a score on every event and
  the scores compare.
- A size class's figure for a set is its median score over that class's
  events. The Dataset view leads with a heatmap of those medians and a
  trend against the current Vertex default.
- One-off runs an observer tries by hand stay with their event and never
  count toward a size class.
- A held-back test set (roadmap, Phase 2, item 3) comes before any default
  changes. The mockup leaves it out for now.

Later breakdowns (forecast zone, problem type, dry or wet) are filters on
the same scores, not separate sweeps.

## Mapping to the code today

| Plan item | What exists | What's missing |
|---|---|---|
| Release and debris outlines | `useDrawAreas` (Terra Draw polygons), the Satellite and Slope angle toggles | An avalanche event record. Tour's avalanche entry is a point, a time, and notes. |
| The linked pit | `snow_profile_tests`, the snow profile editor, the SnowPilot import (CAAML and XML) | Layer density (the editor keeps hand hardness, grain, and wetness), and a marked slab and weak layer |
| Event details | The D-size scale and problem types (Plan form), center and zone ids (`trips`, migration 0006) | Nowhere to store them for an observed avalanche. The forecast zone id stands in for "mountain zone." |
| com4FlowPy runs | `avaframework-service/`, `runout.Model` | A run from a given release polygon. The shared pipeline is aimed at a route: it makes release cells from slope and aspect and needs a line. |
| com1DFA runs | `com1dfa-service/`, whose `dfa` settings already take release thickness, density, mu, and xsi | The same route-aimed pipeline |
| Forest | Nothing | A canopy source (NLCD or LANDFIRE) and com4FlowPy's forest interaction |
| Background jobs | One goroutine per run, in memory, one at a time, 30 minutes (`route_runout.go`, `vertex.go`) | Anything durable. A sleeping backend container cuts a run off. |
| Scoring | The metrics are named in the roadmap (Phase 2, item 4) | Code |

## Schema: migration 0007

Geometry stays GeoJSON in JSONB, as `trip_routes` keeps it. The services
do the spatial work, so PostGIS isn't needed yet. Every reference to
`users` is `ON DELETE CASCADE`, as the schema's conventions require
(see Open decisions).

**`calibration_events`**: one observed avalanche.

- `id`, `created_by`, and optional `trip_id` and `observation_id`, so an
  event recorded on a tour links to its Tour entry. Forecasters can record
  one with no trip.
- `occurred_on`, `release_geojson`, and `runout_geojson` (each checked to
  be a Polygon or MultiPolygon). The runout outline is crown to toe.
- `snow_test_id`, the linked pit (nullable), and `initial_conditions`
  (JSONB): slab thickness, slab density, weak layer grain and depth, and
  dry or wet, each with its source: `measured`, `estimated`, or `entered`.
- `d_size` (1 to 5 in half steps), `problem_type`, `trigger`, `aspect`,
  `elevation_m`, `avalanche_center`, and `avalanche_zone`.
- `status` (`draft`, `submitted`, or `verified`), `verified_by`,
  `verified_at`, `research_consent`, `created_at`, and `updated_at`.

**`calibration_grids`**: one shared sweep definition.

- `engine` (`com4flowpy` or `com1dfa`), `version`, and `params` (the list
  of parameter sets). A new grid is a new row, so old scores stay tied to
  the grid that made them.

**`calibration_batches`**: one grid run on one event.

- `event_id`, `grid_id`, `status`, run counts, and `manifest` (JSONB: the
  service and engine commits, the DEM source and tiles, `ModelVersion`,
  and the machine), as Phase 1, item 4 asks.

**`calibration_runs`**: one parameter set on one event. This table is also
the job queue.

- `batch_id` (null for a one-off run, which has `event_id` instead),
  `params`, `params_hash` (unique per batch), `status`, `lease_until`, and
  `attempts`.
- Scores: `iou` (the critical success index), `hit_rate`,
  `false_alarm_ratio`, `delta_l_m`, and `alpha_sim_deg`; for com1DFA, the
  peak speed and peak pressure.
- A simplified footprint polygon, for drawing the run.

## Architecture

### The services: `POST /simulate`

A second endpoint in the shared pipeline (`app/pipeline.py`, so
`make check-shared` keeps the engines alike). It takes a release polygon,
the observed runout polygon, and a list of parameter sets. It reads the
DEM once around both outlines, runs each set with none of the route rules,
rasterizes the observed outline onto the same grid, and answers each
run's scores and footprint.

- IoU, hit rate, and false alarms are counted on the 10 m cells.
- ΔL is the toe error along the fall line: the modeled toe's distance from
  the crown's top minus the observed toe's. α is atan(H / L) from the
  crown's top to the modeled toe. Write both definitions into TN-02 before
  the first score is shown.
- com1DFA takes the event's slab thickness and density as `dfa`
  settings; the sweep varies mu and xsi.

### The job runner: a queue in Postgres

No new infrastructure:

1. Saving a verified event creates a batch per engine and a pending run
   per parameter set.
2. The backend claims runs with `SELECT ... FOR UPDATE SKIP LOCKED` and a
   lease, and sends them to the engine in chunks of about five, so each
   request fits the timeout and the DEM is read once per chunk.
3. A Worker Cron Trigger calls an internal tick each minute while runs are
   pending. That wakes the backend container, which sleeps after ten
   idle minutes, and keeps the engine awake.
4. A run whose lease runs out is claimed again, up to a few attempts. A
   container that stops loses one chunk, not the batch.

com4FlowPy batches come first. com1DFA uses the same queue; only the
engine and its settings differ. Compute is the limit: a com4FlowPy grid of
85 sets is minutes per event, com1DFA's longer, so the tick runs one chunk
at a time and the batches queue behind each other.

### The drawing screen

Behind an `OBSERVER_ENABLED` flag (on in Innovate, off in production) and
an `OBSERVER_USERS` list, as `RUNOUT_USERS` works today, with
`features.observer` on `/api/me`. Two drawing tools on `useDrawAreas`:
Crown (a solid outline) and Debris (hatched), with Satellite and Slope
angle on by default. A Tour avalanche entry gets "Map this avalanche,"
which starts an event from its point and time, so the record connects.

### The pit extractor

A pure function (`api/pitPhysics.ts`). The observer marks the weak layer;
the slab thickness is the layers above it. Density comes from the pit's
own value when CAAML has one, otherwise from a published hand hardness
relation, marked `estimated`. The observer confirms or edits each value,
and the batches read only what was confirmed.

## Order of work

1. This plan and the roadmap's changes (this PR).
2. One slope method (roadmap, Phase 1, item 2).
3. Migration 0007 and the event API, behind the flag.
4. `/simulate` and its scores in the shared pipeline.
5. The queue, the Cron tick, and the com4FlowPy batches.
6. The drawing screen and the pit extractor, replacing the mockup's
   stand-ins.
7. The com1DFA batches.
8. Forest as a sweep setting, once a canopy source is chosen.

## Before anything is used

- The Privacy Policy gains the observer records and their research use,
  and `PRIVACY_UPDATED` is bumped. A research consent box goes on the
  event.
- The Terms name the new data sources (3DEP is already there for Vertex;
  a canopy source would be new).
- No score, heatmap, or best set is shown outside the Observer workspace,
  and no default changes, until the held-back test (roadmap, Phase 2
  gate).

## Open decisions

1. **Deleting an account.** The schema's rule deletes an observer's
   events with the account. A research set might keep them with the name
   removed instead. Which?
2. **Who is an observer.** A username list in a flag to start, or a roles
   table with a verification step?
3. **Density without a measurement.** Which hand hardness relation, and
   whether an estimated density is good enough for com1DFA at all.
4. **Forest source.** NLCD tree canopy or LANDFIRE, and when.
5. **Course names.** Observers' training levels are described generically
   ("professional observer"), never by one organization's course names.
