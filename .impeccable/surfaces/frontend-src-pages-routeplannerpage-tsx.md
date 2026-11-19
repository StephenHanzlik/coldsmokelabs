---
version: 1
slug: "frontend-src-pages-routeplannerpage-tsx"
primary_target: "frontend/src/pages/RoutePlannerPage.tsx"
related_targets: ["frontend/src/map/TopoMap.tsx","frontend/src/components/RouteWeather.tsx","frontend/src/pages/PlanTab.tsx"]
---

# Route planner

Scope: the Route planner page (`#/route-planner`, and `#/route-planner/<tripId>` for a trip's planned route), in Operate mode. It shares the Conditions page's shell; the map toggles it adds (Satellite) live in TopoMap and reach every trip map.

Audience: any tourer at a desk, before a trip exists, deciding where to go. They sketch or import one route, mark slopes to avoid, a turnaround, and check-ins, read the terrain (slope angle, satellite, 3D, profile) and the weather for a day, then start a trip from it or download it as GPX. Opened from Plan, it shows the trip's own route, map items, and trip-day forecast, read-only.

Constraints: one route, kept in this browser only with the areas and waypoints; no route library; a trip's route changes only in Plan. Never name the training organization or competing apps in UI copy.

User steer (round 2, 2026-11-19): "the panel on a right is a bit crowded thouhg. I like how we had it under on the Plan page. It allowed for richer weather data." Also: one line only, with a way to start a new line and delete the old one; slopes to avoid; waypoints like "turn around" and "check in".

## Direction contract

THESIS: One map with a tool strip over it and the route's sheet under it, read like a map sheet and its key. It refuses the route-tool cockpit of floating panels, toolbars on every edge, and layer trees.

OWN-WORLD: The Winter sheet in the Conditions frame under the graphite bar: a white tool strip with the graphite segmented control (Route, Slopes to avoid, Check-in, Turnaround) and quiet text links, 28px white chips on the map, red dashed areas, white diamond check-ins, the solid TURN pin. Under the map, a white hairline card: figures and actions in the head band, the profile and the lists beside the forecast card, a well foot. Lime only on Start a trip. Mono for codes and measurements.

STORY: Visitors draw a line, mark what to avoid and where to stop, see the distance, climb, and profile, pick a day, and read the forecast at the summit, mid-route, and trailhead. They leave with a trip that already holds the route, the slopes, and the waypoints.

FIRST VIEWPORT: Title, the tool strip, the map as tall as the window allows, and under it the head band with distance, climb, high point, Download GPX, and Start a trip. Empty, only the map and the strip's hint.

FORM: Conditions' map frame plus a tool strip and a route sheet under the map. seed: none (pinned) "We'd want uniformity with 'Conditions'", "functional but not loud", "I like how we had it under on the Plan page".

FINISH: unreviewed and undocumented is unfinished; this build ends with the finish review, the verdict, DESIGN.md, and every shipping raster carrying its provenance
