# Buddy Check data pipeline

How a trip's route and plan reach the avalanche path model, with the Plan
check inside the Go backend. The diagram is Mermaid, which GitHub renders.

```mermaid
flowchart TB
    subgraph FE["1. Frontend"]
        TP["Trip planner<br/>Forecast danger, avalanche problems:<br/>type, size, aspect + elevation band"]
        RP["Route planner<br/>User draws a route"]
    end

    subgraph BE["2. Go Backend"]
        RUN["Build the runout request<br/>one run per problem"]
        R["Rules in Go<br/>required fields filled,<br/>danger not below the zone's rating,<br/>no committing terrain at > Considerable"]
    end
    GJ["GeoJSON<br/>PUT /trips/{id}/route"]
    RP --- GJ --> RUN
    PJ["Plan draft JSON<br/>PUT /trips/{id}/plan"]
    TP --- PJ --> R
    C["Clef-flash (Workers AI)<br/>yes/no questions on the free text:<br/>meaningful? specific to this trip?<br/>agrees with the danger?"]
    R -.-> C -.-> RUN

    subgraph FA["3. FastAPI layer (avaframework-service)"]
        P["Prepare terrain<br/>DEM for route + 1.5 km buffer<br/>Raster for slope angle and aspect<br/>Track with a 10 m buffer"]
        B["Release mask<br/>Slope 30-60 deg<br/>Problem's aspects<br/>Could reach the track (energy line)"]
        A["Filter after the model<br/>Keep only the parts of paths<br/>that reach the track"]
    end
    M["4. Model: AvaFrame com4FlowPy"]

    RUN <-->|"Request: route lines, one run per problem, model settings<br/>POST http://avaframe.internal/runout<br/>Response: path polygons, route crossings"| FA
    P --> B
    B -->|"release.tif"| M
    M -->|"reached cells + energy"| A

    classDef aside fill:#fff,stroke:#999,stroke-dasharray: 5 5
    class C aside
    classDef edgeLabel fill:#e8e8e8,stroke:none
    class GJ,PJ edgeLabel
```

## Notes

- **The route arrives as GeoJSON.** The browser parses a GPX, KML, or
  GeoJSON file (or a line drawn in the Route planner) into a
  FeatureCollection of LineStrings and stores it through
  `PUT /api/trips/{id}/routes/planned`. The backend's `runout.RouteLines`
  keeps only [lon, lat]; the service reads the ground from USGS 3DEP.
- **The plan arrives whole.** `PUT /api/trips/{id}/plan/draft` stores the
  Plan form as one JSON document. Each avalanche problem becomes one run:
  its aspects, and the alpha angle and energy cap of its size class. The
  elevation band is dropped (there are no treeline elevations yet), and the
  forecast danger isn't used by the path model; only the Plan check reads it.
- **The FastAPI layer filters around the model**
  (`avaframework-service/app/pipeline.py`, shared with `flowpy-service/`).
  Before the model, start cells must be on 30° to 60° slopes (35° for loose
  problems), face the problem's aspects (`aspects`), and be able to reach the
  track by the energy-line rule (`reach_release`, `need_height`). After it,
  only cells with the energy to go on to the track (`reach_onward`) and
  paths that touch it (`reach_track`) are kept. The track is the route plus
  10 m on each side.
- **com4FlowPy only, for now.** The diagram shows AvaFrame's com4FlowPy at
  `avaframe.internal`. Today a trip's run
  (`POST /api/trips/{id}/routes/planned/runout`) uses Flow-Py; com4FlowPy
  runs only from Vertex's Engine switch (`POST /api/vertex/run`).
- **The Plan check is Rules in Go and the dotted Clef-flash box.** `POST /api/trips/{id}/plan/check` runs the
  Go rules and Clef-flash's yes/no questions on the stored draft
  (`docs/plan-check.md`). No screen calls it yet, it's on only in Innovate
  (`PLAN_CHECK_ENABLED`), and it doesn't gate the path check yet. The dotted arrow from Clef-flash
  to the runout request is that idea, not working code.
