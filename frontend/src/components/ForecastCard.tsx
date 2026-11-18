import type { Sky } from '../api/types'
import Icon from './Icon'
import WeatherIcon from './WeatherIcon'

// The head and foot both forecast cards share, so Plan's weather on the
// route and the map's point popup read as one card: the weather glyph, what
// the card is, where and when in mono, and one sentence of fact; then the
// chart; then what the numbers are adjusted for and the source.

export function ForecastHead({
  sky,
  kind,
  title,
  soft,
  sub,
}: {
  sky: Sky | null
  kind: string
  title: string
  /** The quieter end of the title: " · 10,400–11,900 ft", " · 33°F now". */
  soft?: string
  sub?: string
}) {
  return (
    <div className="fc-head">
      {sky && <WeatherIcon sky={sky} size={34} />}
      <div className="fc-head-text">
        <p className="fc-kind">{kind}</p>
        <p className="fc-title">
          {title}
          {soft && <span className="fc-title-soft">{soft}</span>}
        </p>
        {sub && <p className="fc-sub">{sub}</p>}
      </div>
    </div>
  )
}

/**
 * What Open-Meteo's licence (CC BY 4.0) asks for, next to the data: credit
 * with a link to open-meteo.com, a link to the licence, and a note of what
 * was changed (the totals are summed here).
 */
export function ForecastFoot({ model, attribution }: { model?: string; attribution?: string }) {
  if (model === 'sample') return <p className="fc-foot">{attribution}</p>
  return (
    <p className="fc-foot">
      Temperatures are adjusted to each elevation, and totals are summed from forecasts, not measured.{' '}
      <a className="source-link" href="https://open-meteo.com/" target="_blank" rel="noopener noreferrer">
        Weather data by Open-Meteo.com
        <Icon name="external" size={11} />
        <span className="sr-only"> (opens in a new tab)</span>
      </a>{' '}
      (
      <a className="source-link" href="https://creativecommons.org/licenses/by/4.0/" target="_blank" rel="noopener noreferrer">
        CC BY 4.0
        <Icon name="external" size={11} />
        <span className="sr-only"> (opens in a new tab)</span>
      </a>
      )
    </p>
  )
}

/** The route's three points, as the profile marks them: summit filled, mid-route half, trailhead open. */
export function BandDot({ band }: { band: 'top' | 'mid' | 'low' }) {
  return <i className={`fc-dot is-${band}`} aria-hidden="true" />
}
