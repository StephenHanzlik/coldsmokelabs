import type { RoadStation, SnotelStation } from '../api/types'
import { iconElement } from '../components/Icon'
import { ageText, compassPoint, isStale } from './conditionLayers'

// The popups a station opens on the Conditions map, built as DOM (MapLibre
// popups live outside React). Every string from a feed goes in as text,
// never markup.

function el<K extends keyof HTMLElementTagNameMap>(tag: K, className: string, text?: string): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag)
  e.className = className
  if (text !== undefined) e.textContent = text
  return e
}

const num = (v: number) => v.toLocaleString('en-US', { maximumFractionDigits: 1 })
const signed = (v: number) => (v > 0 ? `+${num(v)}` : num(v))

type Figure = [label: string, value: string, note?: string]

function card(kind: string, title: string, figures: Figure[], observedAt: string | null, link?: { href: string; text: string }): HTMLElement {
  const root = el('div', 'cx-pop')
  root.append(el('p', 'cx-pop-kind', kind), el('h4', 'cx-pop-title', title))
  const shown = figures.filter(([, v]) => v)
  if (shown.length) {
    const dl = el('dl', 'cx-pop-figs')
    for (const [label, value, note] of shown) {
      const dd = el('dd', '', value)
      if (note) dd.append(' ', el('span', 'cx-pop-note', note))
      dl.append(el('dt', '', label), dd)
    }
    root.append(dl)
  } else {
    root.append(el('p', 'cx-pop-meta', 'No recent readings.'))
  }
  if (observedAt) {
    const when = new Date(observedAt)
    const time = when.toLocaleString([], { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })
    root.append(el('p', `cx-pop-meta${isStale(observedAt) ? ' is-stale' : ''}`, `Reported ${time}, ${ageText(observedAt)}`))
  }
  if (link?.href) {
    const a = el('a', 'source-link cx-pop-link', link.text)
    a.href = link.href
    a.target = '_blank'
    a.rel = 'noopener noreferrer'
    a.append(iconElement('external', 11), el('span', 'sr-only', ' (opens in a new tab)'))
    root.append(a)
  }
  return root
}

const ft = (v: number | null) => (v != null ? `${Math.round(v).toLocaleString('en-US')} ft` : '')

export function snotelPopup(s: SnotelStation): HTMLElement {
  const change = (v: number | null) => (v != null ? `${signed(v)} in 24 h` : undefined)
  return card(
    ['SNOTEL', s.state, ft(s.elevation_ft)].filter(Boolean).join(' · '),
    s.name,
    [
      ['Snow depth', s.snow_depth_in != null ? `${num(s.snow_depth_in)} in` : '', change(s.snow_depth_change_24h_in)],
      ['Snow water', s.swe_in != null ? `${num(s.swe_in)} in` : '', change(s.swe_change_24h_in)],
      ['Air', s.air_temp_f != null ? `${Math.round(s.air_temp_f)}°F` : ''],
    ],
    s.observed_at,
    { href: s.url, text: 'Station page' },
  )
}

export function roadPopup(s: RoadStation): HTMLElement {
  const wind =
    s.wind_avg_mph != null
      ? `${Math.round(s.wind_avg_mph)} mph${s.wind_dir_deg != null ? ` from ${compassPoint(s.wind_dir_deg)}` : ''}`
      : ''
  return card(
    [`Road weather (${s.source})`, s.route, ft(s.elevation_ft)].filter(Boolean).join(' · '),
    s.name,
    [
      ['Air', s.air_temp_f != null ? `${Math.round(s.air_temp_f)}°F` : ''],
      ['Road surface', s.surface_temp_f != null ? `${Math.round(s.surface_temp_f)}°F` : ''],
      ['Wind', wind, s.wind_gust_mph != null ? `gusts ${Math.round(s.wind_gust_mph)}` : undefined],
      ['Humidity', s.relative_humidity_pct != null ? `${Math.round(s.relative_humidity_pct)}%` : ''],
    ],
    s.observed_at,
  )
}
