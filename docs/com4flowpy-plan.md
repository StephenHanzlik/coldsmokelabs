# Plan: move the path model to com4FlowPy

How `flowpy-service/` moves from the original Flow-Py (the user's fork,
pinned at `27ad81d`) to **com4FlowPy**, the Flow-Py that AvaFrame now
maintains as one module of its framework. Written November 2026; nothing
here is built yet.

The reasons, in order:

1. **Speed.** com4FlowPy has a Numba engine (`flowCoreNumba.py`), which
   AvaFrame says matches the Python engine bit for bit. Speed is the path
   check's hardest limit: the Red Lady Bowl plan with one problem took
   6.5 minutes on one core (`flowpy-service/README.md`).
2. **Forest.** com4FlowPy carries a forest layer (added friction, and
   optionally detrainment, on forested cells). The pinned fork has none:
   its docstring lists a forest input that nothing reads.
3. **A maintained upstream.** AvaFrame is active (last commit November 19,
   2026, issues answered under the `[com4]` prefix). The fork's `master`
   stopped at "bug killed."
4. **Room to grow.** com4FlowPy takes rasters of alpha, exponent, and
   energy cap per cell (`varParams`), which per-band alpha or a
   slope-dependent release could use later.

The alternative was porting the forest code from upstream's
`foreste_detrainment` branch onto the fork. That's about the same work and
gives forest only.

## What we take, and what we leave

AvaFrame as a package (`pip install avaframe`) is too heavy for this
service. It pins `numpy<2.0` (we pin 2.2.6), builds with Cython, and pulls
in about 20 packages we don't use (matplotlib, seaborn, pandas, geopandas,
fiona, scikit-learn, contextily, SALib, and more). That weight all serves
`com4FlowPy.py`, the 1,300-line entry point that reads config files,
shapefiles, and run directories.

The core needs none of it:

| File | Lines | Imports from AvaFrame | Other imports |
|---|---|---|---|
| `flowClass.py` | 472 | none | numpy, math |
| `flowCore.py` | 1,014 | `flowClass` | numpy, psutil |
| `flowCoreNumba.py` | 654 | `flowCore.get_start_idx` | numpy, numba |

So the Dockerfile does what it does today: a sparse clone of
`avaframe/AvaFrame` at a pinned commit (`61f1bb90f5ae` was current when this
was written), copying those three files, empty `__init__.py` files for
`avaframe/` and `avaframe/com4FlowPy/` (their imports are absolute), and
AvaFrame's licence into `/opt/flowpy`. New pip packages: `psutil` and
`numba` (which brings llvmlite), pinned like the rest.

No com4FlowPy code lives in this repo, as no Flow-Py code does now. We
copy the files unmodified. If we ever need to change them, that goes in a
fork of AvaFrame with a new pinned commit, not here.

## The physics: what changes and what doesn't

Read line by line against the pinned fork, without forest:

| Part | Same? |
|---|---|
| Energy line (`calc_z_delta`): alpha, the loss per step, the energy cap | Same |
| Routing by slope (`calc_tanbeta`) and the exponent | Same |
| Persistence (direction memory, the 0.707 weights) | Same |
| The main loop: cell order, merging cells that meet, the merged cell keeping the larger energy | Same |
| Travel angles, no-data handling | Same (the distance code moved into `calcDistMin`) |
| Flux redistribution below the flux threshold | **Different** (fixed upstream in January 2025) |

Because the energy rule is unchanged, `release.py`'s pre-filter
(`need_height`, a Bellman-Ford back from the track under Flow-Py's own
energy rule) still agrees with the engine.

The one difference: when some of a cell's neighbours would get less flux
than the threshold, Flow-Py hands that flux to the others. The fork divides
it by the count of neighbours *below* the threshold rather than above, so
each gets the wrong share; and when every neighbour is below, the fork
loses the flux where com4FlowPy keeps it as deposit. This moves a path's
side edges and where its tail stops, not how far its energy reaches (alpha
sets that). `fluxDistOldVersion = True` restores the old behaviour, apart
from values exactly equal to the threshold (`>` became `>=`).

## Steps

Each step is its own PR, compared on the Red Lady Bowl run before it
merges. Steps 1 and 2 must not change any path; only steps 3 and 4 change
the model, and only by choice.

### 1. Swap the engine, same physics

- Dockerfile: the AvaFrame sparse clone and copy above, replacing the fork
  clone. `NOTICE.md`: AvaFrame, the commit, and EUPL-1.2 (see Licence).
- `flowpy_run.py`: call `flowCore.calculation(args)` with arrays in and
  arrays out. The temporary directory and the `.npy` round trip go. Pass
  `fluxDistOldVersion = True`, no forest, no infrastructure, no `varParams`.
  Read the count and `zDelta` arrays back as now.
- Patch `get_start_idx` in both `flowCore` and `flowCoreNumba`: the Numba
  module imports it by name, so patching one module misses the other.
- Keep the Python engine.
- **Golden test:** run the Red Lady Bowl samples through the old engine
  once, store the reached cells and energy heights in
  `flowpy-service/tests/`, and assert the new engine matches. Anything that
  differs stops the step until it's explained.
- Check numpy 2: AvaFrame tests only on numpy 1. The golden test covers it.
- Bump `runout.ModelVersion` (now `flowpy-27ad81d/5`) to name the new engine,
  so stored runs read as stale and rerun. Update the version label in TN-01
  (`MODEL v1 · FLOW-PY 27AD81D`).

### 2. Turn on Numba

- `calculationNumba(args)` in place of `calculation(args)`, same arguments.
- The golden test must still pass.
- Measure the Red Lady Bowl time against the 6.5 minutes, and write it in
  `flowpy-service/README.md`. If Numba is fast enough, revisit the limits
  that speed forced: one request at a time, the 30-minute timeout, and 20
  runs an hour per user.
- Numba compiles on first call. Check how long that takes in the container
  and whether it repeats after each sleep; cache it (`cache=True` needs a
  writable directory for the `flowpy` user) if it's slow.

### 3. Take the flux fix

- Set `fluxDistOldVersion = False`.
- Measure how far path edges move on the Red Lady Bowl run, and whether any
  path starts or stops touching the track.
- This is a model change: bump `runout.ModelVersion`, store a new golden
  file, and check that TN-01 and `docs/avalanche-path-model.md` still
  agree.

### 4. Forest

- A forest raster for the window: a 30 m tree canopy cover layer (USFS/NLCD
  Tree Canopy Cover or LANDFIRE canopy cover; neither source is checked
  yet), scaled to 0 to 1 and resampled to the 10 m grid. It's a new upstream
  read, so it gets the same range-read handling as 3DEP, and the Privacy
  Policy's description of what the server reads may need a line.
- `forestModule = forestFriction`; detrainment stays off, as upstream's
  default.
- Its settings join `runout.Model` and `app/model.py` (kept equal, as now)
  and the Playground's sliders: the most and least added friction (upstream
  defaults 10° and 2°), the speed past which forest has its least effect
  (30 m/s), and `skipForestDist`.
- Forest friction only shortens a path. Whether a forested 35° slope should
  release at all is a separate rule ("no release where canopy cover is over
  X") and a separate decision.
- Bump `runout.ModelVersion`; update "What it can't see" in the model doc
  and MISS-03 in TN-01.

## Uncertainties

### The forest speed threshold: √2·g or 2g?

`flowClass.py` turns the forest speed thresholds into energy line heights
like this:

```python
_sqrt2xG = self._SQRT2 * 9.81
self.noFrictionEffectZDelta = (_vThFr * _vThFr) / _sqrt2xG
```

From ½mv² = mgh, the height for a speed is v² / (2g). The original
`foreste_detrainment` branch's own comment says "derived from 1/2mv^2 =
mgh," which gives 2g, and the same file uses `_SQRT2` for the diagonal step,
so a typo is easy to believe. With √2·g, the default 30 m/s becomes 64.9 m
rather than 45.9 m: the friction keeps acting up to about 1.41 times the
stated speed, and forest stops slides somewhat more than the setting says.

It may be deliberate, for instance if the default forest values were
calibrated with this formula; then "30 m/s" is a label and the value is
right for its calibration. No AvaFrame issue mentions it (searched November
2026). Until upstream answers:

- Copy the formula unchanged; don't fix it in a fork.
- Don't call the threshold a speed in the Playground or TN-01: name it by
  the energy height it sets, or not at all.
- Ask upstream. A draft issue:

> **[com4]: velocity-to-zDelta conversion in forest friction uses √2·g
> instead of 2g?**
>
> In `flowClass.py`, the forest friction and detrainment convert their
> velocity thresholds to an energy line height with
> `(v * v) / (np.sqrt(2) * 9.81)`. From ½mv² = mgh, I'd expect
> h = v² / (2g), and the comment in the original `foreste_detrainment`
> branch of avaframe/FlowPy says "derived from 1/2mv^2 = mgh." With √2·g,
> the default `velThForFriction = 30` gives a zDelta of 64.9 m rather than
> 45.9 m, so the friction effect extends to about 1.41× the stated
> velocity. Is the √2 intended, for example because the defaults were
> calibrated with it, or should it be `2 * 9.81`? If it's intended, a
> comment would help users who set `velThForFriction` as a physical
> velocity.

### The forest code is marked untested upstream

com4FlowPy's own comments on the forest friction and detrainment say "not
yet fully tested!!" and "Definitely re-check/test this function!!". Step 4
needs its own checks: a slope with and without forest, and a path that
should stop in trees, before the defaults are trusted.

### Numba's "bit for bit"

That's AvaFrame's claim. Step 2's golden test checks it on our inputs.

### numpy 2

AvaFrame pins numpy 1. Nothing in the three core files looks
version-specific, but step 1 is the first real test.

### Flat terrain

AvaFrame issue #1282, "circular and backwards flow in flat terrain," is
open. The routing code is the same as the fork's, so we likely have the
same behaviour today; watch it rather than work around it.

## Licence

The fork is GPL-3.0; com4FlowPy is EUPL-1.2. The service only calls the
copied files and runs as its own container, as it does with Flow-Py now,
and EUPL-1.2 lists GPL-3.0 as a compatible licence. Have the attorney look
at it with the other open legal items before step 1 ships. `NOTICE.md`
names AvaFrame, the commit, and the licence; TN-01's credit line and the
Flow-Py paper citation stay, since com4FlowPy is the same model.

## What keeps its name

The model is still Flow-Py, so the service (`flowpy-service/`, the
`flowpy` Compose service, `flowpy.internal`, `FlowPyContainer`, and
`FLOWPY_URL`), the Flowpy Playground, and TN-01's wording keep their names.
Only the source, the version label, and `ModelVersion` change. `CLAUDE.md`'s
stack section names the fork; update it in step 1.
