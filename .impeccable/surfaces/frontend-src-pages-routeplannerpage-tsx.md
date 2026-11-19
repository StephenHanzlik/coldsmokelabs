---
version: 1
slug: "frontend-src-pages-routeplannerpage-tsx"
primary_target: "frontend/src/pages/RoutePlannerPage.tsx"
related_targets: ["frontend/src/map/TopoMap.tsx","frontend/src/components/RouteWeather.tsx"]
---

# Route planner

Scope: the Route planner page (`#/route-planner`, and `#/route-planner/<tripId>` for a trip's planned route), in Operate mode. It shares the Conditions page's shell; the map toggles it adds (Satellite) live in TopoMap and reach every trip map.

Audience: any tourer at a desk, before a trip exists, deciding where to go. They sketch or import one route, read its terrain (slope angle, satellite, 3D, profile) and its weather for a day, then start a trip from it or download it as GPX. Opened from Plan, it shows the trip's own route and trip-day forecast, read-only.

Constraints: one route, kept in this browser only; no route library; a trip's route changes only in Plan. Never name the training organization or competing apps in UI copy.

## Direction contract

THESIS: One map, one route, one quiet margin: a map sheet with its legend column. It refuses the route-tool cockpit of panels, toolbars, and layer trees.

OWN-WORLD: The Winter sheet full-bleed under the graphite bar, 28px white chips with graphite borders top left, translucent-white keys, and a white margin column with hairline rules. Graphite route on a white casing. Lime only on Start a trip. Mono for measurements.

STORY: Visitors draw a line, see its distance, climb, and profile beside it, pick a day, and read the forecast at the summit, mid-route, and trailhead. They leave with a trip already holding the route.

FIRST VIEWPORT: Empty, only the map and a key-style hint under the chips. With a route, a 400px margin column on the right: figures, profile, day, forecast card, then the actions, Start a trip first.

FORM: Conditions' map frame plus the route margin. seed: none (pinned) "We'd want uniformity with 'Conditions'", "functional but not loud".

FINISH: unreviewed and undocumented is unfinished; this build ends with the finish review, the verdict, DESIGN.md, and every shipping raster carrying its provenance
