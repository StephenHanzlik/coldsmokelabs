import type { ForecastZoneProperties } from '../api/types'
import { NO_RATING_COLOR, UNRATED_COLOR, ZoneRating, zoneClock, zoneRating } from '../api/centerForecast'

// A forecast zone's card on the Conditions map: the rating in its own
// color, the zone and its center, when the rating holds (or that it
// expired, or that the zone is off season), any avalanche warning, and the
// button to the center's forecast. Avalanche.org's style guide asks for the
// zone name, center, issue and expiry times, the danger's color and name,
// and a link to the forecast; all of them are here.
//
// Three styles of the rating's head are on trial (CardStyle), picked on
// the page's preview panel in development; one ships.

export type CardStyle = 'band' | 'swatch' | 'scale'
export const CARD_STYLES: { id: CardStyle; label: string }[] = [
  { id: 'band', label: 'A · Color band' },
  { id: 'swatch', label: 'B · Swatch' },
  { id: 'scale', label: 'C · Graphite scale' },
]

// The danger scale's colors, for a rated zone whose feed color is missing.
// The feed's own color wins.
const SCALE = ['#55b64f', '#f4e500', '#ff9933', '#e8282b', '#231f20']
const SCALE_INK = ['#ffffff', '#141b21', '#ffffff', '#ffffff', '#ffffff']

interface Look {
  fill: string
  ink: string
}

/** The head's color for the zone's state: its rating's, else blue (no rating or off season) or grey (expired). */
function look(p: ForecastZoneProperties, r: ZoneRating): Look {
  if (r.level) return { fill: p.color || SCALE[r.level - 1], ink: p.font_color || SCALE_INK[r.level - 1] }
  if (r.expired) return { fill: NO_RATING_COLOR, ink: '#ffffff' }
  return { fill: UNRATED_COLOR, ink: '#ffffff' }
}

const el = <K extends keyof HTMLElementTagNameMap>(tag: K, className: string, text?: string) => {
  const e = document.createElement(tag)
  e.className = className
  if (text !== undefined) e.textContent = text
  return e
}

function head(style: CardStyle, r: ZoneRating, l: Look): HTMLElement {
  const h = el('div', 'zc-head')
  const name = el('div', 'zc-level', r.expired ? 'Rating expired' : r.label)
  const label = el('div', 'zc-label', 'Avalanche danger')
  const text = el('div', 'zc-head-text')
  text.append(name, label)
  if (style === 'swatch') {
    const sw = el('span', 'zc-tile')
    sw.setAttribute('aria-hidden', 'true')
    h.append(sw, text)
  } else {
    h.append(text)
  }
  if (style === 'scale') {
    const scale = el('div', 'zc-steps')
    scale.setAttribute('aria-hidden', 'true')
    for (let i = 1; i <= 5; i++) {
      const step = el('span', 'zc-step')
      if (r.level === i) {
        step.classList.add('is-on')
        step.style.background = l.fill
      }
      scale.append(step)
    }
    h.append(scale)
  }
  return h
}

/** The card for one zone at `now`, in one of the trial styles. */
export function zoneCard(p: ForecastZoneProperties, now: Date, style: CardStyle = 'band'): HTMLElement {
  const r = zoneRating({ type: 'Feature', geometry: { type: 'Polygon', coordinates: [] }, properties: p }, now)
  const l = look(p, r)
  const card = el('div', `zone-card zc-${style}`)
  card.style.setProperty('--zc-fill', l.fill)
  card.style.setProperty('--zc-ink', l.ink)
  if (r.level === 5) card.classList.add('is-extreme')

  if (r.warning) {
    const w = el('div', 'zc-warning')
    w.append(el('strong', '', 'Avalanche warning'), el('span', '', 'A warning is out for this zone. Read it at the center before you go.'))
    card.append(w)
  }

  card.append(head(style, r, l), el('div', 'zc-zone', p.name), el('div', 'zc-center', p.center))

  // The layer's dates are UTC; each is shown on the zone's own clock.
  if (r.expired && r.expires) {
    card.append(el('p', 'zc-note', `The rating expired ${zoneClock(r.expires, p.timezone)}, and the next one isn’t out yet. Check the center for today’s forecast.`))
  } else if (r.offSeason) {
    card.append(el('p', 'zc-note', 'The center has stopped forecasting this zone for the season.'))
  } else if (r.issued && r.expires) {
    card.append(el('p', 'zc-when', `Valid: ${zoneClock(r.issued, p.timezone)} – ${zoneClock(r.expires, p.timezone)}`))
  }

  // The zone's forecast page, or the center's site when there's none.
  if (r.link && /^https:\/\//.test(r.link)) {
    const a = el('a', 'zc-link', 'Get the forecast ↗')
    a.href = r.link
    a.target = '_blank'
    a.rel = 'noopener noreferrer'
    card.append(a)
  }
  return card
}
