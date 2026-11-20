# Buddy Check

A feature brief, written November 2026. Nothing here is built yet. It's a
multi-year feature: this document sets the direction and the first steps,
and later releases add to it.

## The idea

Before signing off a plan, a careful group asks a friend to look it over.
The friend doesn't decide for them. They say "you wrote that you're staying
out of avalanche terrain, but this stretch crosses under a 38° slope," or
"it blew hard from the west on Tuesday and your plan names no wind slab."

Buddy Check is that friend, built from data. It reads the planned route, the
terrain under and above it, the recent and forecast weather, and the plan's
own choices, and it flags where the plan and the data disagree, with the
reason for each flag shown on the map.

## The snow pit rule

Buddy Check works like a snow pit. You dig a pit to test a plan you already
thought through. If the pit shows something you didn't expect, you back off.
A pit that shows nothing doesn't make a slope safe, and you never dig one to
talk yourself into a slope that the forecast, the terrain, and your plan
can't justify.

So Buddy Check gives only red signals, never a green one:

- A flag means "the data disagrees with your plan here; look again."
- No flags means "Buddy Check found nothing to flag," and nothing more. The
  page never says "all clear," "safe," "good to go," or anything that reads
  as approval, and it shows no score.
- Buddy Check is never a reason to take on more than the plan already
  justifies.

This settles the open decision in PRODUCT.md ("whether ColdSmoke Labs will
ever flag concerns"), inside Principle 1: the judgment stays with the group.
Each flag compares the group's own plan with the data and leaves the
conclusion to them. Update PRODUCT.md to say so when the feature ships.

## Who uses it, and when

A planner at a desk, the evening before a tour, with the plan filled in
(route, problems, danger, and terrain exposure). They have just finished the
plan and think it holds together. Their state of mind is "check my work,"
not "plan it for me."

It runs at the end of **Plan**:

- A **Buddy Check** button sits beside **Sign off plan** in Plan's phase
  foot (`PhaseFoot`).
- It's optional. A group can sign off without it.
- If they run it, the result is recorded with the plan: the flags, the time
  of the run, and what it was run on. If the plan or the route changes
  afterward, the result is marked out of date. Reflect can show it later
  next to what happened.

## The page

The button opens a page for the trip (for example `#/trips/<id>/buddy-check`),
built like the Flowpy Playground but with no settings: one large map with
the route, and the flags under it.

- **The map** draws each flag where it applies: the stretch of route, the
  slope or path above it, or the start zone. A flag picked in the list fits
  the map to it and outlines it.
- **Each flag** says three things, in this order:
  1. **What the plan says**, in its own words ("Your plan: No avalanche
     terrain").
  2. **What the data shows**, as measured facts ("The route crosses a 34°
     slope facing NE for 120 m, at 3,350 m").
  3. **Where the data comes from**, and how representative it is ("Slope
     from USGS 3DEP 10 m elevation. Forest from …").
- **Codes**, as the rest of the trip record uses them (for example BC-01,
  BC-02), so a flag can be named in Reflect.
- **Running.** Some checks (avalanche paths) take minutes. The page shows
  progress, as the Playground does, and the checks that finish early can
  show first.
- **No flags.** The snow pit wording above, with what was checked and what
  wasn't.
- **Errors and gaps.** A check that couldn't run (no elevation data, an
  upstream down, a route too large) says so by name. A missing check must
  never read as a check with nothing to flag.

## Two kinds of flag

The core tenet: **as few false positives as possible, so people read every
flag, and no real conflict hidden.** The two pull against each other, so
Buddy Check has two levels:

- **Red flag**: a clear conflict between the plan and the data, with high
  confidence in the data. Example: a plan of "No avalanche terrain" whose
  route crosses an open 35° slope with no forest.
- **Warning**: a likely conflict where the data is less certain, or near a
  threshold. Example: a 31° slope where the forest cover is 40%, or a slope
  that a 10 m grid may smooth over.

A rule that can't reach red-flag confidence with the data it has produces
warnings, not red flags. Each rule's level is set when the rule is
validated (see Validation).

Names: "red flag" is also the name of a Tour observation type. Decide
whether the shared name helps (a red flag is a red flag) or confuses before
the UI is built.

## What "mindset" means here

The group's mindset is what Plan already records. Buddy Check adds no new
Plan field:

- **Terrain exposure** (`terrain_exposure`): "No avalanche terrain," "Some
  avalanche terrain," or "Committing avalanche terrain." Each option's
  description is the rule Buddy Check tests: "No avalanche terrain" says
  "nothing steep above the route"; "Committing" says "only for days when
  avalanches are unlikely."
- **The avalanche problems**: kind, aspects, elevation bands, and size.
- **The forecast danger** (`forecast_danger`, 1 to 5).
- **The slopes to avoid, the turnaround, and the check-ins** drawn in the
  Route planner.

## The checks

Grouped by what they compare. Each group starts with what the app can do
today and grows as the data gets better.

### 1. Terrain against the exposure choice

- The route's own steep stretches (30° and more) against the exposure
  choice.
- Slopes above the route that can release onto it (Flow-Py paths) against
  the exposure choice.
- Terrain traps under the route (gullies, creek beds, cliffs below).
- The route inside a slope to avoid that the plan itself drew.

Start: the avalanche path check's rules (`runout.Findings`) already flag
steep stretches and paths crossed for each exposure. Buddy Check takes them
over as its first checks.

### 2. Problems against the route

- The route on steep slopes with the aspects and elevations of a named
  problem.
- The route under paths of the problems' size.

Start: the path check already runs one Flow-Py run for each problem, on its
aspects. The elevation bands are dropped today, since the app has no
treeline elevation (see Treeline).

### 3. Conditions against the plan

- Recent weather the plan doesn't account for: new snow, strong wind (and
  which slopes it loaded), rain, and rapid warming in the past 72 hours, from
  Open-Meteo's past hours and SNOTEL measurements nearby.
- Forecast weather on the day that changes the problems: warming on sun
  slopes, new snow, wind.
- The forecast danger against the exposure choice. For example, Committing
  terrain on a Considerable day conflicts with the plan's own description of
  Committing.
- Later: the avalanche center's own forecast against the plan's problems (a
  problem the center names that the plan leaves out). This needs the center
  forecast products and their terms of use (see Open decisions).

### Later: the time plan

The turnaround against sunset and the time the route takes, and warming on
sun-facing slopes through the day. The user wants this, after the first
three groups.

## Terrain accuracy: forest, treeline, and release areas

False positives in terrain checks come mostly from start zones that aren't
real: a 35° slope in dense trees, or a small roll. Accuracy work goes here.

### Forest cover and density

- Read a tree canopy cover raster for the route's window: USFS / NLCD Tree
  Canopy Cover (30 m, US, public domain) or LANDFIRE canopy cover and canopy
  height (30 m, US, public domain). Global 10 m canopy height maps (for
  example ETH's, CC BY 4.0) are a possible later upgrade. Check each source's
  terms and how it's served before use.
- The map tiles' own woods (OpenFreeMap / OpenStreetMap landcover) are too
  coarse for this and stay a map layer only.
- Use forest two ways: dense forest removes start zones, and forest slows
  avalanches that run through it (com4FlowPy's forest friction; see
  `docs/com4flowpy-plan.md`).

### Treeline

Avalanche center forecasts rate danger and problems by elevation band
(above, near, and below treeline). To use the bands, Buddy Check needs the
treeline where the route is.

- Derive it locally from the canopy raster and the elevation: the
  elevation, on each aspect, where continuous forest ends in the route's
  window.
- Compare it with the elevation bands the avalanche center uses for its
  zones, where a center publishes them.
- With treeline in hand, the problem roses' elevation bands count, and
  "problems against the route" stops matching every elevation.

### Release areas

The current release rule is "any slope from 30° to 60°." AutoATES's
potential release area (PRA) model adds forest, ground roughness, and wind
shelter, which removes many false start zones. AutoATES v2.0 is GPL-3.0
(github.com/AutoATES/AutoATES-v2.0, checked November 2026), the same licence
as the Flow-Py fork. It also carries a Flow-Py with forest detrainment. Its
code runs in the path service's container, like Flow-Py, and is pinned to a
commit.

## ATES

The user's choice: use the Avalanche Terrain Exposure Scale (ATES) and its
own terms where the licence allows.

- ATES v2 is published in Statham and Campbell (2025), *Natural Hazards and
  Earth System Sciences* 25, 1113 to 1137, doi 10.5194/nhess-25-1113-2025,
  under CC BY 4.0. That licence allows reuse and adaptation with credit, so
  its class names (Non-avalanche terrain, Simple, Challenging, Complex, and
  Extreme) can appear in the app with a citation.
- AutoATES v2.0 (GPL-3.0) classifies terrain into ATES classes from the
  elevation, the forest, the release areas, and Flow-Py runouts. Buddy Check
  can classify the route's stretches with it and compare each class with
  the exposure choice.
- "OpenATES": no project by that name was found (November 2026). Confirm
  what it refers to.
- How the plan's three exposure choices map onto the ATES classes is a
  decision to make, not to assume (for example, does "Some avalanche
  terrain" accept Challenging but flag Complex?).
- CLAUDE.md's naming rule forbids reusing a curriculum's terrain-level names.
  ATES is a published, openly licensed scale, not that curriculum, and the
  user chose to use it. Record that exception in CLAUDE.md when ATES terms
  first appear in the app.

## Validation

The team validates each rule with its own methods before it ships, and
sets the rule's level (red flag or warning) from that work. This brief
doesn't prescribe how.

## Compute

The user is willing to spend compute for accuracy. Buddy Check runs in the
path service (`flowpy-service/`) and can take minutes. The com4FlowPy
plan's Numba step is what makes it practical.

### What runs where

| Work | Where | Why |
|---|---|---|
| com4FlowPy runs for the named problems | On demand, in the path service | Depends on the plan; minutes with Numba. |
| Canopy cover, treeline, AutoATES release areas and classes | On demand at first, then cached per tile (below) | Properties of the ground, not of the day or the plan. Measure AutoATES's wind shelter and roughness filters before relying on them on demand. |
| Back-calculation (`infra`) | On demand only where a slow answer is fine | It forces com4FlowPy's Python engine (see `docs/com4flowpy-plan.md`). |
| com1DFA, com8, and com9 (full flow models) | Not in the service | Minutes to hours a run, and the full AvaFrame package (numpy 1, Cython, about 20 more dependencies). Use offline, to check Flow-Py on known paths. |
| ana4 and ana6 (probability maps, calibration) | Offline, on a laptop or a batch job started by hand | Work done once to choose defaults. |

### The container

Cloudflare Containers allow up to 4 vCPU, 12 GiB of memory, and 20 GB of
disk an instance (`standard-4`, or a custom type up to that; defaults that
Cloudflare can raise), with images as large as the disk (checked November
2026). The path service runs on `standard-2` (1 vCPU, 6 GiB) with
`max_instances: 1` today.

- Move to `standard-4`, and run each problem on its own core.
- Compile Numba while building the image (a warm-up run in the Dockerfile),
  since its on-disk cache is lost with each instance.
- Check com4FlowPy's `handleMemoryAvailability`: `psutil` can report the
  host's memory rather than the container's limit, and the function waits
  for free memory.

### Durable jobs

Containers have no fixed run time limit, but a host restart can stop one at
any time (`SIGTERM`, up to 15 minutes, then `SIGKILL`), and so can a deploy
or a sleep. A check that takes minutes must survive that:

- **Job state lives in the existing Neon database**, owned by the Go
  backend, as `route_runouts` holds the path check's runs: queued, running,
  done, or failed, with the result. No new database.
- **The path service stays stateless.** It takes a request, does the work,
  and answers. Work in progress lives in its memory and temporary disk and
  is lost when it stops; the backend sees the job unfinished and sends it
  again.
- **Handle `SIGTERM`** in the service, so a stopped run fails fast rather
  than hanging until `SIGKILL`.

### More than one check at a time

Most groups plan the evening before, so checks bunch up. With one instance
and one request at a time, the last group waits for every other. Before
Buddy Check is open to everyone: a queue in the backend, more instances
(`max_instances`), and each job on its own instance.

### Caching the terrain in R2

The ground-only layers (canopy cover, treeline, release areas, and ATES
classes) are the same for every trip in an area. Calculate them once per
tile and keep them in **R2**, Cloudflare's object storage:

- R2 is durable file storage, like Amazon S3, not an in-memory cache and
  not a database. Files stay until deleted, through deploys and stopped
  containers.
- Store each layer as a Cloud Optimized GeoTIFF, named by tile (for example
  `terrain/z12/655/1583/canopy.tif`). rasterio reads them by range requests
  through R2's S3 API, as it reads 3DEP now. (Containers can also mount a
  bucket as a folder through FUSE.)
- The first check in a new area calculates and stores the tiles; later
  checks there read them. A check then does only what depends on the plan:
  the problems' Flow-Py runs and the comparison with the plan.
- Later, a scheduled batch job can fill whole forecast zones ahead of time,
  overnight. That's where extra compute helps most.
- R2 charges for storage and requests, not for egress. The container needs
  an R2 API token as a Worker secret, like the email token.
- A tile's layers carry the version of the method that made them, so a
  change to the method recalculates them rather than mixing old and new.

## Scope of the first release

The low-hanging fruit, with data the app already has:

1. The page, the button beside Sign off, the recorded result, and the "out
   of date" state.
2. Terrain against the exposure choice, from the path check's existing
   rules.
3. Problems against the route, by aspect only (no bands until treeline).
4. The danger against the exposure choice.
5. Recent weather from Open-Meteo and SNOTEL against the problems, as
   warnings.

Then, in order: forest cover, treeline, AutoATES release areas and classes,
the avalanche center's forecast, the time plan, and running the same checks
on the recorded track in Reflect.

## Boundaries

- No go/no-go call, no risk rating, no score, no "safe," no green check.
- No new Plan questions.
- Doesn't change the plan. It only reads it.
- No accuracy claims in the UI or marketing (PRODUCT.md: none may be
  invented). Describe the sources and their limits instead.
- Doesn't replace avalanche education, the forecast, or the group's own
  look at the slope.

## Open decisions

- The visual treatment of red flags and warnings. Danger Rust is only for
  errors and invalid fields today, and no badge is coloured (DESIGN.md). The
  map already draws paths in `RUNOUT_RED`. A new signal needs a DESIGN.md
  rule before the page is built.
- Whether "red flag" shares its name with the Tour observation type.
- How the three exposure choices map to ATES classes.
- "Some avalanche terrain" says each slope is "chosen before you leave," but
  the plan has no way to mark chosen slopes, only slopes to avoid. Without
  that, a steep stretch on a "Some" plan can't be told apart from one that
  was overlooked.
- The avalanche center forecast check needs the center products' terms of
  use (the National Avalanche Center question is still open).
- The thresholds for "recent weather the plan doesn't account for" (how
  much snow, how much wind).
- The feature flag: off in production and on in Innovate, as with the path
  check, until it's ready.
- The Terms and Privacy Policy: new data sources (canopy rasters) and a
  feature that comments on a plan need lines in both when it ships.

## Sources

- Statham, G. and Campbell, C. (2025): The Avalanche Terrain Exposure Scale
  v.2, NHESS 25, 1113 to 1137, doi 10.5194/nhess-25-1113-2025 (CC BY 4.0).
- Toft, H. et al. (2024): AutoATES v2.0, in NHESS (confirm the volume and
  pages); code at github.com/AutoATES/AutoATES-v2.0 (GPL-3.0).
- `docs/com4flowpy-plan.md` and `docs/avalanche-path-model.md`, for the path
  model this builds on.
