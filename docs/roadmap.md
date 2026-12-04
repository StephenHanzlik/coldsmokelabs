# Roadmap: the app, the model, and the case for both

Written November 2026, a week before the public launch. It ties together
the plans already in `docs/` (the path model, the com4FlowPy move, the
Plan check, Buddy Check, its compute, and the mobile app) into one order
of work, and adds
what those plans leave out: who each part is for, how the model earns
trust, and what to read and understand before presenting it.

The bar for the model: work that could stand as a talk at a regional
snow and avalanche workshop (the Colorado Snow and Avalanche Workshop,
CSAW, and its siblings in Utah and the Northwest) and then as a paper at
the International Snow Science Workshop (ISSW). That bar is the organizing
idea of this document. Every model step below either produces evidence a
reviewer would ask for, or it waits.

**Priority update, late November 2026.** The order of work is now:

1. The Plan, Tour, and Reflect logbook, launched as it is.
2. The **Observer workspace**: professional observers record avalanches
   they saw (release and debris outlines, a linked pit, and the event's
   size and problem), and background sweeps score com4FlowPy and com1DFA
   settings against them, by size class. This is Phase 2 made into a
   product, and its plan is `docs/observer-calibration-plan.md`.
3. Route checks for tourers (the path check and Buddy Check's data
   checks), held back until the sweeps have calibrated the settings.

Vertex stays as it is, behind its flags, with nothing new added to it.
Phase 1's slope method still comes first, since the sweeps calibrate on it.

## Known issue: two slope methods

**Flagged November 2026; fix in Phase 1, step 2.** The slope angle is
computed two different ways:

| Where | Method | Used for |
|---|---|---|
| `frontend/src/map/slope.ts` | Horn's 3 × 3 kernel (eight neighbours, weighted) | The slope-angle shading on every map |
| `flowpy-service/app/terrain.py` (`slope_aspect`) | `np.gradient`, a 2-point central difference (four neighbours) | The model's release cells (30° to 60°, 35° for loose), aspects, and the route's steep stretches |

On the same DEM the two disagree, most on rough ground and near ridges
and gullies. A cell can be a start zone in the model while the map shades
it under 30°, or the reverse, and the model's aspect sectors can differ
from what the map suggests. Nothing reconciles them today. A reviewer
comparing the paths with the slope shading will see it first, so it
comes before any calibration: calibrating on one method and drawing with
another bakes the gap into the settings.

The fix: pick one kernel (Horn is the GIS standard and smooths noise),
use it in both places, and add a cross-check test on shared fixture
tiles, as the terrain elevation golden files do. Bump
`runout.ModelVersion`, since the release cells change.

## Who we build for

Two products, weighted equally, with a clean line between them that already
exists in the code: the HTTP boundary between the Go backend and the path
services (`flowpy-service/`, and `avaframework-service/` for AvaFrame).

The model is named the **Vertex engine**. Its page in the app, where
testers run it on any route, is **Vertex** (`#/vertex`). "The path check"
below means the Vertex engine's check of a route.

| | The app (ColdSmoke Labs) | The Vertex engine (the route path model) |
|---|---|---|
| What it is | Trip planner and logbook: Plan, Tour, and Reflect, plus the weather and route tools that feed a trip. | A route-aimed avalanche path model: Flow-Py (then com4FlowPy) with the reach filter, the energy trim, and the track rules. |
| Licence | Proprietary (`LICENSE`). | Open source. Flow-Py is GPL-3.0 and com4FlowPy is EUPL-1.2, so the service's own code should be published under a compatible licence. |
| Primary users | Backcountry tourers, trained or not, at a desk before and after a tour (PRODUCT.md). | Researchers, avalanche centers, terrain mappers (ATES), guide services that model their own terrain, and the AvaFrame community. |
| Secondary users | Partners and groups who share a trip; course students who keep a record. | Other apps that want a path check behind an API. |
| What success looks like | A complete, connected record per trip, and tourers who come back each tour. | A cited, reproducible method that others run, critique, and extend. |
| How it pays or grows | Free now. A paid tier, if ever, is for depth in the record and the tools, never for safety-relevant information. | Citations, contributions, upstream fixes, and credibility that flows back to the app. |
| What it must never do | Make the go/no-go call, rate a party's risk, or claim accuracy. | Claim accuracy beyond what its validation shows. |

**Buddy Check is part of the app, not of the Vertex engine.** Buddy Check
reviews a group's plan: the Plan check first, then the rules that compare
the plan with the data. The Vertex engine answers where avalanches can
reach a route. Buddy Check reads those paths as one source of data, as any
other client of the engine could. Each has its own name, its own release,
and its own gates, so one can ship or change without the other.

The two feed each other. The app's Reflect records (avalanches seen, where,
how big) are the one validation source no other researcher has, and the
model's credibility is the one thing a competing planner can't copy.

**Decision to make:** publish `flowpy-service/` as its own public
repository. Its code doesn't depend on the app, it already calls GPL code
at arm's length, and an ISSW paper wants a citable code release (a tagged
version with a Zenodo DOI). The app stays private.

## The soul: how to choose what to work on

PRODUCT.md's principles make one filter (1 to 4 below; 6 to 8 there
carry items 5 and 6 and the rule on model claims, so `/impeccable` sees
them). `/roadmap-check` runs this filter against a change. Run every roadmap item through it before spending time.

1. **The judgment stays with the group.** The app prompts, structures,
   records, and (with Buddy Check) shows red signals. It never shows a
   green light, a score, or "safe."
2. **Support training, don't replace it.** Every model output links to how
   it works (TN-01) and what it can't see.
3. **The record connects.** A feature that adds an isolated log loses to one
   that links Plan, Tour, and Reflect.
4. **Be honest about where data comes from.** A model output carries its
   inputs, its version, and its limits.
5. **Actionable, not alarmist.** A check that flags everything is ignored.
   Minimize false positives without hiding real conflicts.
6. **No fudges.** Caution goes in the model's physics and settings, chosen
   from evidence, not in the drawing.

**Where design time goes.** By surface mode (the Impeccable skill's modes):

| Surface | Mode | Invest | Hold back |
|---|---|---|---|
| Plan, Tour, Reflect | Operate | Precision, speed of entry, the links between phases. | New visual worlds; the look is settled (DESIGN.md). |
| Technical notes (TN-01, TN-02, ...) | Read | Heavily. This is the legitimacy surface: the method, the citations, the figures, and the limits, in public. | Marketing tone. A note reads like a paper's methods section in plain words. |
| Plan check findings | Operate | One line per finding, linked to its field, in the phase foot at Sign off. | Any pass badge, score, or "approved"; nothing that blocks sign-off. |
| Buddy Check page | Operate | The red flag and warning treatment (needs a DESIGN.md rule first), the justification for each flag, and the link from each flag to its evidence. | Any green, any score, any summary verdict. |
| Vertex (the Vertex engine's page) | Operate, internal | Only what helps calibration: side-by-side runs and export of results. | Polish for the public; it's a tuning tool. |
| Landing | Persuade | The problem a tourer has, and the demo. | Model claims, until a paper backs them. |

## The plan, in phases

Each phase ends at a gate: evidence that must exist before the next phase
starts. Dates follow the season, since validation data comes from winter.

### Phase 0: launch (now to December 8, 2026)

Already planned (`launch-week-plan`): production on November 30, Reddit on
December 3, and Show HN on December 8. The model stays behind
`RUNOUT_USERS`. No model work ships to the public.

**Gate:** the app is live and the upstream budgets hold through the Reddit
week.

### Phase 1: verification (December 2026 to February 2027)

Verification asks "does the code compute what we say it computes?" It
comes before validation ("does the model match nature?"), and it's the
part reviewers check first (Oberkampf and Roy, 2010).

1. **Move to com4FlowPy, same physics** (`docs/com4flowpy-plan.md` steps 1
   and 2). The golden test that compares reached cells, flux, and energy
   against the pinned fork is the first verification artifact.
2. **One slope method, written down** (see Known issue, above). The map's slope shading
   (`frontend/src/map/slope.ts`) uses Horn's 3 × 3 kernel; the service
   (`flowpy-service/app/terrain.py`) uses `np.gradient`, a 2-point central
   difference. On the same DEM they disagree, most on rough ground, so a
   cell can be a start zone in the model and shaded 29° on the map. Pick
   one (Horn is the GIS standard and smooths noise), use it in both, and
   add a cross-check test like the terrain elevation golden files.
3. **Analytic test cases.** A planar slope, a cone, and a parabolic
   path profile where the energy line's runout has a closed form:
   L = H / tan α. The model must reproduce each within one cell.
4. **A run manifest.** Each result already has an input hash. Add what a
   reviewer needs to rerun it: the code commits (the service and the
   upstream engine), the DEM source and its tiles, every setting, and the
   machine. Store it with the result and print it in exports.
5. **Upstream the √2·g question** (the draft issue in
   `docs/com4flowpy-plan.md`). An open, answered issue is evidence of care.
6. **The parameter sweep** (`docs/avalanche-path-model.md`, improvement 1),
   recorded as a table that goes straight into TN-02.

**Gate:** a verification report (TN-02, "How we test the path model") with
every test above passing in CI.

### Phase 2: validation data (winter 2026 to 2027)

The model's settings are a first guess (D1 to D5 alpha and energy cap).
Calibration needs observed avalanches with a known size and a mapped
runout. The Observer workspace (`docs/observer-calibration-plan.md`) is
how the app collects and scores them: one shared grid of settings run on
every event, and each set judged by its median score over a size class.

1. **Build the reference set.** Sources, in order of value:
   - Professional observers' records in the Observer workspace: mapped
     release and debris outlines with a pit beside them.
   - Observed avalanches with mapped outlines from US avalanche centers'
     public observation pages (check each center's terms; ask, as with the
     National Avalanche Center email).
   - Historical path atlases and runout studies for named US paths
     (published in ISSW proceedings and center reports).
   - Satellite and aerial mapping of avalanche outlines (the SLF's work;
     see Hafner and others).
   - The app's own Reflect records, once tourers log avalanches with a
     place and size (needs an opt-in for research use, and a Privacy
     Policy line, before any is used).
   - The user's own field days.
2. **Record each case the same way:** outline, release area, D size,
   problem type, date, snowpack depth (nearest SNOTEL), and source.
3. **Hold back a test set** before tuning anything. Calibrate on the
   rest; report only the held-back results.
4. **Metrics,** reported per size class:
   - Runout distance error (modeled minus observed, along the path).
   - Overlap of modeled and observed outlines (hit rate, false alarm area,
     and a critical success index).
   - For the route question itself: did the model say the path reaches the
     track, and did it?
   - A sensitivity analysis over the settings (Saltelli's variance method;
     AvaFrame already uses SALib), so the paper can say which settings
     matter and which don't.

**Gate:** calibrated per-size defaults, with their uncertainty, and a
held-back score. Only then does `DefaultModel` change, with a
`ModelVersion` bump.

### Phase 3: Buddy Check rules, backtested (spring 2027)

Each rule (`docs/buddy-check.md`) gets a backtest before it gets a level.
Buddy Check runs only on a plan that passes the Plan check (below), and
takes over its rules rather than writing them again.

1. **Backtest against accident reports.** McCammon and Haegeli (2007)
   evaluated rule-based decision tools by applying them to accident
   records. Do the same: for each well-documented accident with a known
   route and forecast, would the rule have flagged it?
2. **Measure the false alarms.** Accidents have no denominator. Use the
   app's own submitted trips (with consent) and the user's own days as the
   "nothing happened" set, and report how often each rule fires on them.
3. **Set the level from the evidence:** a red flag where the rule is both
   sensitive and specific, a warning where it's only sensitive.
4. **Forest, treeline, and release areas** in the order Buddy Check lists
   them, each validated with the Phase 2 set before it ships.

**Gate:** each rule has a published hit rate and false alarm rate, and a
reason for its level.

### Phase 4: present and release (summer to fall 2027)

1. **CSAW (or USAW, NSAW) talk.** A practitioner audience: the route
   question, the three rules, the validation results, and the limits.
   Regional workshops want practical value more than novelty.
2. **ISSW paper.** ISSW papers are short, practitioner-and-researcher
   papers with an oral or poster slot. The contribution: aiming a runout
   model at a route (the reach filter by Bellman–Ford on the energy line,
   the energy trim, and the track rule), calibrated by avalanche size on
   US paths. Check the next ISSW's call for abstracts; they are usually
   due in the spring before the fall meeting.
3. **A journal paper later,** if the validation set grows: *Geoscientific
   Model Development* (where Flow-Py was published, and which requires
   code and data availability) or *Natural Hazards and Earth System
   Sciences*.
4. **The public release.** The path check and Buddy Check go to the
   mailing list in fall 2027 (`launch-before-runout`), linked to the talk,
   the paper, and the technical notes.

**Gate for presenting:** the full method is reproducible by a stranger
from the public repo, the manifest, and the reference set.

### Major feature: Buddy Check, step 1, the Plan check (December 2026 to February 2027)

`docs/plan-check.md`. Buddy Check runs in two steps: this check first, and
the data checks (Phase 3's rules, which read the Vertex engine's paths)
only on a plan that passes it. A light check at Sign off plan that the group
actually planned: the required fields are filled, the free text is a real
answer about this trip (read by Clef-flash on Workers AI), and the plan
doesn't contradict the day's rating (the danger picked below the zone's,
or Committing terrain on a Considerable day). It never says a plan is
good, and it doesn't block sign-off.

It's the **gate in front of the Vertex engine**: the path check and Buddy Check
run only on a plan that passes. That keeps path estimates away from
plans nobody thought through (the liability), and it keeps the Flow-Py
container asleep for them (the compute). So it comes before any model
output reaches the public in Phase 4.

1. Configuration and the backend check: the Workers AI client, the rules,
   the Clef-flash questions, and `POST /api/trips/{id}/plan/check`, behind
   `PLAN_CHECK_ENABLED` (on in Innovate, off in production).
2. A fixture set of complete, lazy, and gibberish plans, and thresholds set
   from it: no complete plan may get a finding.
3. The findings in Plan's phase foot at sign-off.
4. The gate on the path check's POST, then on Buddy Check.
5. The result recorded with the sign-off.
6. The Privacy Policy and Terms lines for Workers AI, then production.

**Gate:** the fixture set's complete plans draw no findings, and the
legal pages name Workers AI, before the flag goes on in production.

### In parallel: the app

These keep the commercial side moving and don't wait for the model.

- Plan the next day (copy a trip's group, place, center, and route).
- The short Plan summary for the paper field book.
- Saving the route forecast into the plan at sign-off.
- Confirming a changed email by code.
- The mobile app (`docs/mobile-app-plan.md`), after a season of web use
  shows what people do on a phone.

## Pillars of understanding

What someone must understand, with the code that does it and the primary
source for it. "Primary" means the original paper or report, not a
summary of it.

| Pillar | The math | Where in the code | Primary source |
|---|---|---|---|
| Slope and aspect from a DEM | Slope = atan(√(∂z/∂x² + ∂z/∂y²)); aspect = atan2 of the downhill gradient. The kernel choice changes the answer. | `frontend/src/map/slope.ts` (Horn), `flowpy-service/app/terrain.py` (`np.gradient`) | Horn (1981); Zevenbergen and Thorne (1987) |
| The energy line and alpha angle | tan α = H / L, so the runout L ≈ H / tan α. Energy height at a step: z_δ = z_δ,prev + Δz − Δs · tan α. | `calc_z_delta` in Flow-Py's `flow_class.py`; `frontend/src/api/energyLine.ts` | Heim (1932); Lied and Bakkehøi (1980); McClung and Lied (1987) |
| The speed cap | v = √(2 g z_δ), from ½mv² = mgh. Energy caps by size: 10 m is 14 m/s. | `backend/internal/runout/model.go` | D'Amboise and others (2022) |
| Spreading the flow | Share to each lower neighbour ∝ (tan β)^exp, with persistence toward the flow's direction. | `calc_tanbeta`, `calc_persistence` in Flow-Py | Holmgren (1994); Gamma (2000); Horton and others (2013) |
| Can a start cell reach the track? | A shortest path on the energy a path needs, by Bellman–Ford (not Dijkstra, since a drop lowers the energy needed: negative edges). | `flowpy-service/app/release.py` (`need_height`) | Bellman (1958) |
| Distances and projection | Haversine on a sphere for distances; UTM for the 10 m grid. Both must agree with the browser's profile. | `flowpy-service/app/route.py`, `routeProfile` in the frontend, `backend/internal/terrain` | Sinnott (1984); Snyder (1987) |
| Elevations | Terrarium decoding, bilinear interpolation, and densifying to 20 m. Written twice, kept in agreement by golden files. | `frontend/src/map/terrainElevation.ts`, `backend/internal/terrain/` | AWS Terrain Tiles documentation; USGS 3DEP |
| Why avalanches release | Weak layer, slab, trigger, and terrain; problem types, likelihood, and size. | The Plan form's problems, `SizeClass` | Schweizer, Jamieson, and Schneebeli (2003); Statham and others (2018) |
| Terrain classes | ATES v2 and its automated mapping. | Not built yet (Buddy Check) | Statham and Campbell (2025); Larsen and others (2020); Toft and others (2024) |
| Decision support | Rule-based tools, their backtests, and the heuristic traps they guard against. | Buddy Check rules | McCammon (2004); McCammon and Haegeli (2007); Haegeli and others (2006) |
| Scoring a forecast | Hit rate, false alarm ratio, critical success index, ROC curves. | The validation harness (Phase 2) | Wilks (2019); Fawcett (2006) |
| Verification and validation | The difference between checking code and checking the model against nature. | CI tests, TN-02 | Oberkampf and Roy (2010) |

## Reading list

### Books, in reading order

1. Tremper, B. (2018). *Staying Alive in Avalanche Terrain*, 3rd ed. The
   Mountaineers Books. The practitioner's frame, and the source of
   "actionable, not alarmist."
2. McClung, D. and Schaerer, P. (2006). *The Avalanche Handbook*, 3rd ed.
   The Mountaineers Books. The physics and runout chapters (confirm
   whether a newer edition is out).
3. Fesler, D. and Fredston, J. (2011). *Snow Sense*, 5th ed. Alaska
   Mountain Safety Center. Short; human factors.
4. Munter, W. (2003). *3x3 Lawinen*. Pohl & Schellhammer. The origin of
   rule-based reduction methods, which Buddy Check descends from.
5. Oberkampf, W. and Roy, C. (2010). *Verification and Validation in
   Scientific Computing*. Cambridge University Press. Chapters 1 to 3 are
   enough.
6. Wilks, D. (2019). *Statistical Methods in the Atmospheric Sciences*,
   4th ed. Elsevier. The forecast verification chapter.
7. Snyder, J. (1987). *Map Projections: A Working Manual*. USGS
   Professional Paper 1395. Reference only: the UTM chapter.

### Papers, by pillar

The model's lineage:

- Heim, A. (1932). *Bergsturz und Menschenleben*. Fretz & Wasmuth.
- Lied, K. and Bakkehøi, S. (1980). Empirical calculations of
  snow-avalanche run-out distance based on topographic parameters.
  *Journal of Glaciology* 26(94), 165–177.
- McClung, D. and Lied, K. (1987). Statistical and geometrical definition
  of snow avalanche runout. *Cold Regions Science and Technology* 13,
  107–119.
- Holmgren, P. (1994). Multiple flow direction algorithms for runoff
  modelling in grid based elevation models: an empirical evaluation.
  *Hydrological Processes* 8, 327–334.
- Gamma, P. (2000). dfwalk: ein Murgang-Simulationsprogramm zur
  Gefahrenzonierung. *Geographica Bernensia* G66 (confirm the series
  number).
- Horton, P., Jaboyedoff, M., Rudaz, B., and Zimmermann, M. (2013).
  Flow-R, a model for susceptibility mapping of debris flows and other
  gravitational hazards at a regional scale. *Natural Hazards and Earth
  System Sciences* 13, 869–885.
- D'Amboise, C., Neuhauser, M., Teich, M., Huber, A., Kofler, A., Perzl,
  F., Fromm, R., Kleemayr, K., and Fischer, J.-T. (2022). Flow-Py v1.0: a
  customizable, open-source simulation tool to estimate runout and
  intensity of gravitational mass flows. *Geoscientific Model
  Development* 15, 2423–2439. doi 10.5194/gmd-15-2423-2022. **Read
  first.**

Process models, for contrast (what Flow-Py is not):

- Bartelt, P., Salm, B., and Gruber, U. (1999). Calculating dense-snow
  avalanche runout using a Voellmy-fluid model with active/passive
  longitudinal straining. *Journal of Glaciology* 45(150), 242–254.
- Christen, M., Kowalski, J., and Bartelt, P. (2010). RAMMS: numerical
  simulation of dense snow avalanches in three-dimensional terrain.
  *Cold Regions Science and Technology* 63, 1–14.
- Tonnel, M., Wirbel, A., Oesterle, F., and Fischer, J.-T. (2023).
  AvaFrame com1DFA (v1.3): a thickness-integrated computational avalanche
  module. *Geoscientific Model Development* 16, 7013–7035 (confirm the
  pages).

Calibration:

- Fischer, J.-T., Kofler, A., Fellin, W., Granig, M., and Kleemayr, K.
  (2015). Multivariate parameter optimization for computational snow
  avalanche simulation. *Journal of Glaciology* 61(229), 875–888.

Terrain and release areas:

- Horn, B. (1981). Hill shading and the reflectance map. *Proceedings of
  the IEEE* 69(1), 14–47.
- Zevenbergen, L. and Thorne, C. (1987). Quantitative analysis of land
  surface topography. *Earth Surface Processes and Landforms* 12, 47–56.
- Bühler, Y., Kumar, S., Veitinger, J., Christen, M., Stoffel, A., and
  Snehmani (2013). Automated identification of potential snow avalanche
  release areas based on digital elevation models. *Natural Hazards and
  Earth System Sciences* 13, 1321–1335.
- Veitinger, J., Purves, R., and Sovilla, B. (2016). Potential slab
  avalanche release area identification from estimated winter terrain: a
  multi-scale, fuzzy logic approach. *Natural Hazards and Earth System
  Sciences* 16, 2211–2225.
- Sykes, J., Haegeli, P., and Bühler, Y. (2022). Automated snow avalanche
  release area delineation in data-sparse, remote, and forested regions.
  *Natural Hazards and Earth System Sciences* 22, 3247–3270.

Terrain classes:

- Statham, G., McMahon, B., and Tomm, I. (2006). The Avalanche Terrain
  Exposure Scale. *Proceedings of ISSW 2006*, Telluride.
- Larsen, H., Hendrikx, J., Slåtten, M., and Engeset, R. (2020).
  Developing nationwide avalanche terrain maps for Norway. *Natural
  Hazards* 103, 2829–2847.
- Toft, H. and others (2024). AutoATES v2.0. *Natural Hazards and Earth
  System Sciences* (confirm the volume and pages).
- Statham, G. and Campbell, C. (2025). The Avalanche Terrain Exposure
  Scale v.2. *Natural Hazards and Earth System Sciences* 25, 1113–1137.
  doi 10.5194/nhess-25-1113-2025.

Snowpack and hazard:

- Schweizer, J., Jamieson, B., and Schneebeli, M. (2003). Snow avalanche
  formation. *Reviews of Geophysics* 41(4), 1016.
- Statham, G., Haegeli, P., Greene, E., Birkeland, K., Israelson, C.,
  Tremper, B., Stethem, C., McMahon, B., White, B., and Kelly, J. (2018).
  A conceptual model of avalanche hazard. *Natural Hazards* 90, 663–691.
  The source of the problem types and size scale the Plan form uses.
- Statham, G. and others (2010). The North American public avalanche
  danger scale. *Proceedings of ISSW 2010*, Squaw Valley.

Decision support (Buddy Check):

- McCammon, I. (2004). Heuristic traps in recreational avalanche
  accidents: evidence and implications. *Avalanche News* 68.
- Haegeli, P., McCammon, I., Jamieson, B., Israelson, C., and Statham, G.
  (2006). The Avaluator: a Canadian rule-based avalanche decision support
  tool for amateur recreationists. *Proceedings of ISSW 2006*, Telluride.
- McCammon, I. and Haegeli, P. (2007). An evaluation of rule-based
  decision tools for travel in avalanche terrain. *Cold Regions Science
  and Technology* 47, 193–206. **The model for Phase 3.**

Validation data:

- Hafner, E. and others (2022). Automated avalanche mapping from SPOT 6/7
  satellite imagery with deep learning. *The Cryosphere* 16 (confirm the
  pages).

Scoring:

- Fawcett, T. (2006). An introduction to ROC analysis. *Pattern
  Recognition Letters* 27, 861–874.

Where to find more: the ISSW proceedings archive at Montana State
University's library (arc.lib.montana.edu/snow-science) holds every ISSW
paper since 1976 and is searchable. Read five recent runout and terrain
papers there before writing the abstract, for the format and the bar.

**Check every citation against the original before it goes in a talk,
a note, or a paper.** The ones marked "confirm" were written from memory.

## People and places for review

Legitimacy also comes from people who aren't us looking at the work.

- **AvaFrame** (Austria's BFW and the University of Innsbruck): the
  com4FlowPy maintainers. Upstream issues first, then a request to review
  the route-aiming method.
- **SLF** (Swiss Federal Institute for Snow and Avalanche Research): the
  release area and satellite mapping work.
- **Montana State University's Snow and Avalanche Laboratory**: AutoATES
  and US validation data.
- **A US avalanche center forecaster**: for the practitioner's view
  before CSAW, and for observation data terms.
- **A local guide**: for whether the findings on known terrain match
  what an expert sees.

## What not to do

- No general steep terrain run and no second overlay (decided in PR #125).
- No accuracy claims anywhere until a held-back score backs them, and then
  only that score, with its limits.
- No model output in the public app before Phase 4.
- No speed work beyond what the sweeps and the validation need: Numba is
  enough for one-at-a-time checks.
- No offline field capture yet (PRODUCT.md).
- No new Plan questions for the model's sake (Buddy Check's boundary).
- No Plan check wording that reads as approval, and no blocked sign-off.

## Open decisions

1. Publish `flowpy-service/` as a public repository, and under which
   licence (GPL-3.0 now; check against EUPL-1.2 after the com4FlowPy move,
   with the attorney).
2. Opt-in for research use of Reflect records, and its Privacy Policy line.
3. Which kernel the slope method standardizes on (Horn is recommended).
4. The target meeting: which regional workshop first, and which ISSW.
5. Whether the paper names the app, or presents the model alone with the
   app as one user of it.
6. A paid tier's shape, if any, and the rule that safety-relevant
   information is never behind it.
7. Whether the Plan check's gate opens when the text check couldn't run
   (`docs/plan-check.md`, Open decisions).
