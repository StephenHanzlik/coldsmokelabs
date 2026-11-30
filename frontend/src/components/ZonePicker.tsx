import { useMemo, useState } from "react";
import type { ForecastZones } from "../api/types";
import { zoneFill, zoneRating } from "../api/centerForecast";

// Picks a forecast zone of one center. Zones with distinct names are listed
// by name. A center whose zones repeat a name (CAIC's are all "CAIC zone")
// shows its zones on a small map instead, numbered north to south, so the
// user taps the shape they tour in. One quiet line says what is chosen.

/** True when the zones can't be told apart by name, so the map is the picker. */
export function zonesNeedMap(zones: ForecastZones): boolean {
  const names = zones.features.map((f) => f.properties.name.trim().toLowerCase());
  return new Set(names).size < names.length;
}

function rings(geometry: { type: string; coordinates: unknown }): number[][][] {
  const polys = geometry.type === "MultiPolygon" ? (geometry.coordinates as number[][][][]) : [geometry.coordinates as number[][][]];
  return polys.flat();
}

function centerOf(geometry: { type: string; coordinates: unknown }): [number, number] {
  const pts = rings(geometry).flat();
  return [pts.reduce((s, p) => s + p[0], 0) / pts.length, pts.reduce((s, p) => s + p[1], 0) / pts.length];
}

/** A zone's label as the picker shows it: its number on the map, or its name when names are distinct. */
export function zoneLabel(zones: ForecastZones, id: string): string {
  if (!zonesNeedMap(zones)) return zones.features.find((f) => String(f.id) === id)?.properties.name ?? "";
  const numbered = zones.features
    .filter((f) => f.id != null)
    .map((f) => ({ id: String(f.id), lat: centerOf(f.geometry)[1] }))
    .sort((a, b) => b.lat - a.lat);
  const i = numbered.findIndex((z) => z.id === id);
  return i < 0 ? "" : `Zone ${i + 1}`;
}

export default function ZonePicker({
  zones,
  value,
  onChange,
  disabled,
  id,
}: {
  zones: ForecastZones;
  value: string | null;
  onChange: (zone: string) => void;
  disabled?: boolean;
  id?: string;
}) {
  const [open, setOpen] = useState(false);
  const list = useMemo(() => {
    const withId = zones.features.filter((f) => f.id != null);
    // North to south, so the numbers match a reader's eye on the map.
    return withId
      .map((f) => ({ id: String(f.id), name: f.properties.name, feature: f, center: centerOf(f.geometry) }))
      .sort((a, b) => b.center[1] - a.center[1])
      .map((z, i) => ({ ...z, number: i + 1 }));
  }, [zones]);
  const mapMode = useMemo(() => zonesNeedMap(zones), [zones]);
  const chosen = list.find((z) => z.id === value) ?? null;
  // Filled as the Conditions map fills them: an expired rating is grey and
  // a zone with no rating blue, never the feed's leftover color.
  const now = new Date();

  if (!mapMode) {
    return (
      <select id={id} className="input" aria-label="Forecast zone" value={value ?? ""} onChange={(e) => e.target.value && onChange(e.target.value)} disabled={disabled}>
        <option value="">{value ? "" : "Not chosen yet"}</option>
        {list.map((z) => (
          <option key={z.id} value={z.id}>
            {z.name}
          </option>
        ))}
      </select>
    );
  }

  const all = list.flatMap((z) => rings(z.feature.geometry).flat());
  const minX = Math.min(...all.map((p) => p[0]));
  const maxX = Math.max(...all.map((p) => p[0]));
  const minY = Math.min(...all.map((p) => p[1]));
  const maxY = Math.max(...all.map((p) => p[1]));
  const k = Math.cos((((minY + maxY) / 2) * Math.PI) / 180);
  const width = (maxX - minX) * k;
  const height = maxY - minY;
  const project = ([lon, lat]: number[]) => [((lon - minX) * k).toFixed(4), (maxY - lat).toFixed(4)];
  const pathOf = (geometry: { type: string; coordinates: unknown }) =>
    rings(geometry)
      .map((ring) => "M" + ring.map((p) => project(p).join(" ")).join(" L") + " Z")
      .join(" ");

  return (
    <div className="zone-pick">
      <div className="zone-pick-row">
        <span>
          Touring zone: <strong>{chosen ? `Zone ${chosen.number}` : "not chosen"}</strong>
        </span>
        <button type="button" className="btn btn-quiet btn-sm" onClick={() => setOpen(!open)} disabled={disabled} aria-expanded={open}>
          {open ? (chosen ? "Done" : "Cancel") : chosen ? "Change" : "Choose"}
        </button>
      </div>
      {open && (
        <div className="zone-pick-body">
          <svg className="zone-pick-map" viewBox={`0 0 ${width.toFixed(4)} ${height.toFixed(4)}`} role="group" aria-label="Forecast zones">
            {list.map((z) => (
              <g key={z.id}>
                <path
                  d={pathOf(z.feature.geometry)}
                  className={`zone-pick-zone${z.id === value ? " is-on" : ""}`}
                  style={{ fill: zoneFill(z.feature, now), fillOpacity: z.feature.properties.fillOpacity ?? 0.6 }}
                  onClick={() => !disabled && onChange(z.id)}
                >
                  <title>{`Zone ${z.number}`}</title>
                </path>
                <text
                  x={project(z.center)[0]}
                  y={project(z.center)[1]}
                  className={`zone-pick-num${z.id === value ? " is-on" : ""}`}
                  textAnchor="middle"
                  dominantBaseline="middle"
                  // The map is drawn in degrees, so the label is sized in them: about 11px on screen.
                  style={{ fontSize: width * 0.035, fill: (zoneRating(z.feature, now).level && z.feature.properties.font_color) || "var(--ink)" }}
                >
                  {z.number}
                </text>
              </g>
            ))}
          </svg>
          <p className="help">Tap the zone you are touring in.</p>
        </div>
      )}
    </div>
  );
}
