# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Users

Any backcountry ski tourer. That includes people with no formal avalanche
training, not only course graduates. They use ColdSmoke Labs in three situations:

- **Before a tour**, at home, to prepare a trip: who's going, the objective and
  route, the forecast, the avalanche problems, the terrain plan, and the
  emergency plan.
- **After a tour**, back home at a computer, to write up in full what they
  saw in the field (observations, snow profile tests, plan changes,
  risk-reduction tactics), working from the notes they jotted by hand on the
  tour.
- **After a tour**, to reflect: summarize the day, reflect on the decision
  points and capture lessons learned.

## Product Purpose

ColdSmoke Labs gives each backcountry ski tour a structure and a record, organized
around the three-phase trip planning framework that avalanche education
programs teach: **Plan → Tour → Reflect**. It exists so that the preparation,
the field observations and the reflection for a trip live together in one
place and stay connected. A tourer should get better at decisions over time,
not just keep a log.

Success means a tourer finishes a trip with a complete, connected record:
a plan that was actually thought through, observations tied to that trip, and
a reflection that refers back to specific observations. That record should go
well beyond what the brief prompts in a paper field book have room for.

## Positioning

It's a trip planner and logbook first: the in-depth desk companion to a paper
field book, not a replacement for it. It also covers the weather and route
tools tourers otherwise open other apps for (forecasts at a point and along a
route, SNOTEL, slope angle, satellite imagery, 3D, profiles, and GPX), so a
trip can be planned without leaving it. Those tools feed a trip rather than
stand alone: the Route planner starts a trip, and Plan links back to it. The
field book's concepts are all here, but with much more room to work through
each one. The paper book
still goes on the tour. The three phases are linked records in one trip. A
reflection refers to the specific observations it reflects on. Field reminders, such as
the departure check and the "Stay aware" loop, sit next to the data, so the
framework's prompts and the tourer's own record are in the same place. It's
an independent hobby project and isn't affiliated with or endorsed by any
avalanche education organization.

## Operating Context

ColdSmoke Labs is used at a computer, before and after the tour. A paper field
book carries the plan into the field and carries the observations back:

1. **Plan** at a computer before the tour, in depth.
2. **Copy the essentials** of the plan into the paper field book before
   leaving.
3. **In the field**, write observations by hand in the notebook.
4. **Back home**, enter those notes at the desktop and write them up in
   full in Tour.
5. **Reflect** afterward, also at the desk.

Live entry on a phone in the field is **not** the current assumption. There
is no offline sync, and building one would be a deliberate future decision.
- Trip lifecycle: `plan → tour → reflect → submitted`, shown as Plan, Tour, Reflect, and Submitted.
- The Conditions page is one large map: Avalanche.org's forecast zones,
  SNOTEL stations, and a point forecast on click. It's open to anyone
  signed in, and nothing on it is saved to a trip.
- The Route planner is the same frame for one route: draw or import it, read
  its terrain and its forecast for a day, then start a trip with it. The route
  stays in the browser until then. Opened from Plan, it shows the trip's own
  route and trip-day forecast. Plan records the weather; the map pages show it.
- Deployed at `coldsmokelabs.io`.

## Capabilities and Constraints

- **Trips**: name, US state, start and end dates, party, status.
- **Plan**: assemble the group, anticipate the hazard (avalanche problems),
  choose and manage avalanche terrain, plan the emergency, go/no-go checklist,
  sign-off. Parts of the Plan form are still mocked on the frontend.
- **Tour**: a departure check (gear, time plan, communication plan, beacon
  function check). The "Stay aware" loop, repeated at each juncture. Timestamped
  observations (weather, terrain, avalanche, red flag, general). Snow profile
  tests (compression test, extended column test, propagation saw test, pit
  profile). Field notes on plan changes and risk-reduction tactics. Each entry
  can have a location and a note on why it matters.
- **Reflect**: summary, decision-point reflections, lessons learned.
  Submission to an external observation feed is planned but not built.
- No authentication yet. A single seeded demo user owns everything.
- Terminology: **Plan, Tour, and Reflect** are the phase names. A **trip** is the
  unit, and the field terms (avalanche problem, ECT, PST, red flag) are
  standard avalanche-education vocabulary.
- **Weather lives on the map pages, not in Plan.** Plan asks the group to read
  the sources and write down what matters; it links to the Route planner and
  the Conditions map for the forecasts. `Plan.weather_forecast` is still an
  unused JSONB column.
- **Future action:** a short Plan summary sized for copying into the paper
  field book before the tour. This is noted for later and isn't scheduled.
- **Open decision:** whether ColdSmoke Labs will ever flag concerns, for example a
  high forecast danger or a logged red flag. For now it only prompts and
  records, but the door is deliberately left open.

## Brand Commitments

- Product name: **ColdSmoke Labs** (the domain is coldsmokelabs.io). Published under
  Cold Mountain Software.
- **Naming constraint (binding):** never name or spell out the avalanche
  education organization whose field book inspired the Plan/Tour/Reflect
  structure. This applies to code, comments, docs, commit messages, and UI copy.
  Use generic language instead, such as "a structured trip planning framework"
  or "avalanche education programs". See `CLAUDE.md`.
- Voice so far: plain, direct, and imperative, written like field-book prompts
  ("Prepare before you leave", "Conduct a departure check", "Stay aware").

## Evidence on Hand

- Hero photo: `marketing/web/source/hero-pine-trees.jpg` (served as WebP from
  `frontend/public/images/`), by Doug Duffee on
  Unsplash. The credit is shown on the landing page and must stay with the
  photo.
- Real product screenshots: `frontend/public/images/preview-plan.png`,
  `preview-tour.png`, `preview-reflect.png`.
- **None of the following exists, and none may be invented:** testimonials,
  user counts, partner or organization endorsements, safety outcome claims,
  accuracy claims about forecasts.

## Product Principles

1. **The judgment stays with the group.** ColdSmoke Labs prompts, structures and
   records. It doesn't make go/no-go calls or rate a party's risk. If it ever
   flags concerns, it should surface conditions and leave the conclusion to
   the user.
2. **Support training, don't replace it.** Users may have no formal training,
   so field terms need plain-language context where they appear. Nothing
   should imply that using the app stands in for avalanche education or
   experience.
3. **The record connects.** Plan, observations, and reflection belong to one trip
   and refer to each other. Features should strengthen those links, not add
   isolated logs.
4. **Be honest about where data comes from.** Show the source and how
   representative a reading is, such as the forecast's elevation and that its
   totals are forecasts, not measurements, in as few words as that takes.
   Never present a valley reading as conditions on the slope.
5. **Depth at the desk, brevity in the field.** ColdSmoke Labs is where the
   field book's brief prompts get worked through thoroughly. It's denser than
   the paper book on purpose. The paper book stays the tool on the tour, so
   ColdSmoke Labs works with it rather than competing with it.
6. **Actionable, not alarmist.** A check that flags everything gets ignored.
   Any signal the app raises (Buddy Check, the Vertex engine) must keep false
   positives low without hiding real conflicts. Red signals only: never a
   green light, a score, or "safe."
7. **No fudges.** Caution belongs in the model's physics and settings, chosen
   from evidence, not in how a result is drawn or worded.
8. **No model claims before validation.** A model output reaches the public
   app, the landing, or marketing only after the roadmap's gates are met
   (`docs/roadmap.md`), and then claims only what its held-back score shows.
   The technical notes are where the method and its limits are shown in the
   open; design time spent there builds trust that a claim can't.
