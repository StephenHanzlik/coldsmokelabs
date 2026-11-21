import type { ForecastZoneProperties, ForecastZones } from '../api/types'

// Development only: the real zones with one center's zones rewritten so
// every state a zone can be in shows at once (each rating, Extreme,
// warnings, an expired rating, no rating, and off season), to check the map
// and the cards before a real storm brings them. The Conditions page offers
// it on a panel that production builds never show.

export const PREVIEW_CENTER = 'UAC'

const HOUR = 3_600_000
const utc = (ms: number) => new Date(ms).toISOString().slice(0, 19)

type State = { name: string; props: Partial<ForecastZoneProperties> }

function states(now: number): State[] {
  const valid = { start_date: utc(now - 6 * HOUR), end_date: utc(now + 18 * HOUR) }
  const rated = (level: number, danger: string, color: string, font: string, extra: Partial<ForecastZoneProperties> = {}) => ({
    danger_level: level,
    danger,
    color,
    font_color: font,
    off_season: false,
    warning: { product: null },
    ...valid,
    ...extra,
  })
  return [
    { name: 'Low', props: rated(1, 'low', '#55b64f', '#ffffff') },
    { name: 'Moderate', props: rated(2, 'moderate', '#f4e500', '#141B21') },
    { name: 'Considerable', props: rated(3, 'considerable', '#ff9933', '#ffffff') },
    { name: 'High', props: rated(4, 'high', '#e8282b', '#ffffff') },
    { name: 'Extreme', props: rated(5, 'extreme', '#231f20', '#ffffff') },
    { name: 'High, with a warning', props: rated(4, 'high', '#e8282b', '#ffffff', { warning: { product: 'warning' } }) },
    { name: 'Extreme, with a warning', props: rated(5, 'extreme', '#231f20', '#ffffff', { warning: { product: 'warning' } }) },
    {
      name: 'Expired (was Considerable)',
      props: rated(3, 'considerable', '#ff9933', '#ffffff', { start_date: utc(now - 26 * HOUR), end_date: utc(now - 2 * HOUR) }),
    },
    { name: 'No rating', props: { danger_level: -1, danger: 'no rating', color: '#888888', off_season: false, start_date: null, end_date: null, warning: { product: null } } },
    { name: 'Off season', props: { danger_level: -1, danger: 'no rating', color: '#888888', off_season: true, start_date: null, end_date: null, warning: { product: null } } },
  ]
}

/** The zones with the preview center's zones given every state, in the layer's order; each zone's name says which. */
export function previewZones(fc: ForecastZones, now = Date.now()): ForecastZones {
  const all = states(now)
  let n = 0
  return {
    ...fc,
    features: fc.features.map((f) => {
      if (f.properties.center_id?.toUpperCase() !== PREVIEW_CENTER || n >= all.length) return f
      const s = all[n++]
      return { ...f, properties: { ...f.properties, ...s.props, name: `${f.properties.name} (preview: ${s.name})` } }
    }),
  }
}
