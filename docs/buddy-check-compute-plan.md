# Plan: compute for Buddy Check

Where Buddy Check's work runs, how its jobs survive a stopped container,
how more than one check runs at a time, and how the terrain layers are
cached. Written November 2026; nothing here is built yet. The feature
itself is in `docs/buddy-check.md`, and the move to com4FlowPy, which this
builds on, is in `docs/com4flowpy-plan.md`.

The user is willing to spend compute for accuracy. The aim is to spend it
where it changes the answer, and to keep the service as simple as it is
now.

## Where things stand

- The path service (`flowpy-service/`) runs Flow-Py in a Cloudflare
  container, `FlowPyContainer`: `standard-2` (1 vCPU, 6 GiB),
  `max_instances: 1`, asleep five minutes after its last request
  (`cloudflare/wrangler.jsonc`, `cloudflare/src/index.ts`).
- The Go backend runs one check at a time (`runoutSlots = 1` in
  `internal/httpapi/route_runout.go`). A POST answers 202 and the run goes
  on in the backend after it, with up to 30 minutes to wait for the slot
  and 30 minutes to run (`runout.Timeout`).
- Each trip's run is a row in `route_runouts` (migration 0002): `pending`,
  `done`, or `failed`, with the result or the error, keyed by trip. A
  pending run older than both waits and a margin was cut off (a restart,
  say) and reads as failed; a new POST starts it again. Nothing restarts it
  on its own.
- The Red Lady Bowl plan with one problem took 6.5 minutes on one core.

## Principles

- **The path service stays stateless.** It takes a request, does the work,
  and answers. Anything that must outlive a request is stored by the
  backend.
- **No new database.** Job state goes in the Neon database the backend
  already uses.
- **Spend compute once per place, not once per trip.** What depends only on
  the ground is calculated once and kept; a check calculates only what
  depends on the plan.
- **A missing answer never looks like an empty one.** A job that didn't
  finish says so; it never reads as a check with nothing to flag.

## What runs where

| Work | Where | Why |
|---|---|---|
| com4FlowPy runs for the plan's problems | On demand, in the path service | Depends on the plan. Minutes with Numba. |
| Canopy cover and treeline | On demand at first, then cached per tile | Raster reads and array math, like the 3DEP reads now. Properties of the ground. |
| AutoATES release areas and classes | On demand at first, then cached per tile | Properties of the ground. Its wind shelter and roughness filters are heavier than slope; measure them before relying on them on demand. |
| Back-calculation (`infra`) | On demand, only where a slow answer is fine | It forces com4FlowPy's Python engine. |
| com1DFA, com8, and com9 (full flow models) | Offline | Minutes to hours a run, and the full AvaFrame package (numpy 1, Cython, about 20 more dependencies). Use them to check Flow-Py on known paths. |
| ana4 and ana6 (probability maps, calibration) | Offline, on a laptop or a batch job started by hand | Work done once to choose defaults. |

## The container's limits

From Cloudflare's documentation, checked November 2026:

- Up to 4 vCPU, 12 GiB of memory, and 20 GB of disk an instance
  (`standard-4`, or a custom type up to that size). These are defaults that
  Cloudflare can raise on request.
- Images up to the instance's disk size.
- No fixed run time limit, but no guaranteed run time either: a host
  restart can stop an instance at any time, with `SIGTERM`, up to 15
  minutes to exit, and then `SIGKILL`. A deploy stops instances the same
  way.
- Thousands of instances an account.

## Steps

Each step is its own PR, and each is useful on its own. Steps 1 to 3 come
before Buddy Check is open to everyone; steps 4 and 5 make it faster as use
grows.

### 1. A larger container, and the problems in parallel

- `FlowPyContainer` to `standard-4` (4 vCPU, 12 GiB) in both environments.
- Run each problem's com4FlowPy run on its own core (a process pool in the
  service), so a check takes as long as its slowest problem.
- Compile Numba while building the image (a warm-up run in the
  Dockerfile). Numba's on-disk cache lives in the instance and is lost when
  it stops, so without this every cold start compiles again.
- Check com4FlowPy's `handleMemoryAvailability`. It uses `psutil` and
  waits for free memory, and `psutil` can report the host's memory rather
  than the container's limit. Test on the first deploy.
- Measure the Red Lady Bowl time again and write it in
  `flowpy-service/README.md`.

### 2. Durable jobs

The table exists; what's missing is starting a cut-off job again without
someone pressing a button.

- Buddy Check gets its own table, keyed by trip like `route_runouts`, with
  the same states plus `running`, an attempt count, and a lease (who holds
  the job, and until when). An additive migration, as the deploy rules
  require.
- The backend claims a job by taking its lease in one statement (`UPDATE …
  WHERE lease has expired … RETURNING`, or `SELECT … FOR UPDATE SKIP
  LOCKED`), so a job runs once even if two backends ever run together.
- On start, and on a timer, the backend picks up jobs whose lease expired:
  a container that stopped, a backend that restarted, or a deploy. After a
  set number of attempts, a job fails with an error the page can name.
- The service handles `SIGTERM`: it stops the run and answers at once, so
  the backend learns of the stop rather than waiting out the lease.
- The page polls while a job is out, as the Playground does. That also
  keeps the backend awake, since it sleeps ten minutes after its last
  request.

### 3. More than one check at a time

Most groups plan the evening before a tour, so checks arrive together.
With one instance and one run at a time, the last group waits for all the
others.

- The jobs table is the queue: a pending job waits for a free slot.
- More instances: raise `max_instances`, and send each job to its own
  instance (for example by addressing the container by job, not by one
  fixed name), so jobs don't share cores.
- The backend's slots (`runoutSlots`) match the instances.
- Keep a per-user limit, as the path check has (20 runs an hour), so one
  account can't fill the queue.
- The page says where a job is in the queue while it waits.

### 4. Terrain layers cached in R2

The ground-only layers (canopy cover, treeline, release areas, and ATES
classes) are the same for every trip in an area. Calculate them once per
tile, and keep them.

**R2** is Cloudflare's object storage, like Amazon S3:

- It's durable file storage, not an in-memory cache and not a database.
  Files stay until deleted, through deploys and stopped containers.
- It stores files by name, with no queries.
- It charges for storage and requests, not for egress.

How the cache works:

- Each layer is a Cloud Optimized GeoTIFF, named by tile and by the version
  of the method that made it (for example
  `terrain/v1/z12/655/1583/canopy.tif`). A change to a method gets a new
  version, so old and new layers never mix.
- The service reads the layers by range requests through R2's S3 API, as
  rasterio reads 3DEP now. Containers can also mount a bucket as a folder
  (FUSE); the S3 API is the simpler start.
- A check reads the tiles its window covers. A missing tile is calculated,
  used, and written back, so the first check in a new area is the slow
  one.
- Two checks that need the same missing tile may both calculate it. The
  result is the same, so the later write is harmless; a lock isn't needed
  at first.
- The container needs an R2 API token, kept as a Worker secret, like the
  email token. Each environment gets its own bucket.
- A layer built from a licensed source carries that source's credit, as the
  map tiles do (for example a CC BY canopy height map).

### 5. Filling forecast zones ahead of time

- A scheduled job (a Worker cron trigger that starts a batch run) fills the
  tiles of whole forecast zones overnight, starting with the zones where
  trips are planned.
- It runs on its own instances, never in the slots that checks use.
- This is where large amounts of compute help most: none of it delays a
  user.

### 6. Offline tools

- A Docker image (not deployed) with the full AvaFrame package, for
  com1DFA, ana4, and ana6.
- Its results are new defaults for `runout.Model` and `app/model.py`, and
  notes in `docs/avalanche-path-model.md`, never layers that checks read
  directly.

## Open decisions

- R2 and a scheduled batch job are new parts of the stack. Both need a
  line in the Privacy Policy only if they store anything about a user; the
  terrain layers don't.
- How many instances, and how many attempts before a job fails.
- The tile size and zoom for the cached layers: large enough that a route
  needs few tiles, small enough that a new area is quick.
- Whether a tile is ever refreshed when its source data changes (canopy
  rasters are released every few years), or only when the method's version
  changes.
- The cost ceiling. Instances are billed while they run; set an account
  alert before step 3 or 5.
