import type { ForecastZoneProperties } from '../api/types'
import { ZoneRating, zoneClock, zoneRating } from '../api/centerForecast'

// A forecast zone's card on the Conditions map: any avalanche warning, the
// rating, the zone and its center, when the rating holds (or that it
// expired, or that the zone is off season), and the button to the center's
// forecast. Avalanche.org's style guide asks for the zone name, center,
// issue and expiry times, the danger's color and name, and a link to the
// forecast; all of them are here.
//
// The head is graphite, as the app's overview card is: the danger's name
// in light text (readable on every rating, where white on the feed's
// orange or green isn't), over the five steps of the danger scale with
// the rating's step lit, taller, in its color. Plan's ratings card shows
// a rating the same way, as text over a bar of its color. Extreme rings the
// whole head in red, as the map rings the zone, and its step is striped red
// and grey like caution tape, since the feed's near-black vanishes on graphite.

// The danger scale's colors, for a rated zone whose feed color is missing.
// The feed's own color wins.
const SCALE = ['#55b64f', '#f4e500', '#ff9933', '#e8282b', '#231f20']

const el = <K extends keyof HTMLElementTagNameMap>(tag: K, className: string, text?: string) => {
  const e = document.createElement(tag)
  e.className = className
  if (text !== undefined) e.textContent = text
  return e
}

function head(p: ForecastZoneProperties, r: ZoneRating): HTMLElement {
  const h = el('div', 'zc-head')
  // The scale says what the word rates; a screen reader is told.
  const name = el('div', 'zc-level', r.expired ? 'Rating expired' : r.label)
  name.prepend(el('span', 'sr-only', 'Avalanche danger: '))
  const steps = el('div', 'zc-steps')
  steps.setAttribute('aria-hidden', 'true')
  for (let i = 1; i <= 5; i++) {
    const step = el('span', 'zc-step')
    if (r.level === i) {
      step.classList.add('is-on')
      // Extreme's step is caution tape (index.css), not the feed's near-black.
      if (i < 5) step.style.background = p.color || SCALE[i - 1]
    }
    steps.append(step)
  }
  h.append(name, steps)
  return h
}

/** The card for one zone at `now`. */
export function zoneCard(p: ForecastZoneProperties, now: Date): HTMLElement {
  const r = zoneRating({ type: 'Feature', geometry: { type: 'Polygon', coordinates: [] }, properties: p }, now)
  const card = el('div', 'zone-card')
  if (r.level === 5) card.classList.add('is-extreme')

  if (r.warning) {
    const w = el('div', 'zc-warning')
    w.append(el('strong', '', 'Avalanche warning'), el('span', '', 'A warning is out for this zone. Read it at the center before you go.'))
    card.append(w)
  }

  card.append(head(p, r), el('div', 'zc-zone', p.name), el('div', 'zc-center', p.center))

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
