import type { Feature, MultiPolygon, Polygon } from 'geojson'
import type { ForecastZoneProperties, ForecastZones, RouteGeoJSON } from './types'
import { inPolygon, routeStart } from './routePlanner'
import { dangerLabel } from './planForm'

// Today's danger ratings for a trip's avalanche center, from Avalanche.org's
// map layer, for Plan's Conditions section. The layer carries only each
// zone's highest rating for the day and the standard travel advice for it;
// the forecast itself is on the center's site, and the card always sends
// people there. Avalanche.org asks that a rating never shows past its
// expiry, so an expired one reads as no rating.

export type Zone = Feature<Polygon | MultiPolygon, ForecastZoneProperties>

/** The center's own zones from the whole layer. Ids are lowercase here and upper case there. */
export function zonesOfCenter(fc: ForecastZones, centerId: string): ForecastZones {
  const id = centerId.toLowerCase()
  return { ...fc, features: fc.features.filter((f) => f.properties.center_id?.toLowerCase() === id) }
}

/** The layer's dates are UTC with no zone mark; a missing or unreadable one is null. */
export function layerTime(s: string | null | undefined): Date | null {
  if (!s) return null
  const d = new Date(/[zZ]|[+-]\d\d:?\d\d$/.test(s) ? s : `${s}Z`)
  return Number.isNaN(d.getTime()) ? null : d
}

export interface ZoneRating {
  name: string
  /** The zone's forecast page, else the center's site. */
  link: string | null
  /** 1 to 5 while a rating is current, else null (no rating, or expired). */
  level: number | null
  /** "Considerable", or "No rating". */
  label: string
  advice: string | null
  issued: Date | null
  expires: Date | null
  /** The rating ran out and the next one isn't in yet. */
  expired: boolean
  /** The center has stopped forecasting this zone for the season. */
  offSeason: boolean
  warning: boolean
}

export function zoneRating(z: Zone, now: Date): ZoneRating {
  const p = z.properties
  const issued = layerTime(p.start_date)
  const expires = layerTime(p.end_date)
  const expired = !!expires && expires.getTime() <= now.getTime()
  const rated = p.danger_level >= 1 && p.danger_level <= 5 && !expired
  const offSeason = !rated && !!p.off_season
  return {
    name: p.name,
    link: p.link || p.center_link || null,
    level: rated ? p.danger_level : null,
    label: rated ? dangerLabel(p.danger_level) : offSeason ? 'Off season' : 'No rating',
    // The advice goes with the rating, so an expired rating's goes too.
    advice: expired ? null : p.travel_advice?.trim() || null,
    issued,
    expires,
    expired,
    offSeason,
    warning: !expired && !!p.warning?.product,
  }
}

/** The zone the route starts in, when there's a route and it starts in one of these zones. */
export function zoneOfRoute(zones: ForecastZones, route: RouteGeoJSON | null | undefined): Zone | null {
  const start = route ? routeStart(route) : null
  if (!start) return null
  return (
    zones.features.find((f) =>
      f.geometry.type === 'Polygon' ? inPolygon(start, f.geometry.coordinates) : f.geometry.coordinates.some((p) => inPolygon(start, p)),
    ) ?? null
  )
}

/**
 * What the card shows: the route's own zone when the route starts in one,
 * else every zone of the center, highest rating first (the layer's order
 * otherwise). The advice shown is the first zone's, so it's the advice for
 * the highest rating.
 */
export function centerRatings(zones: ForecastZones, route: RouteGeoJSON | null | undefined, now: Date) {
  const own = zoneOfRoute(zones, route)
  const list = (own ? [own] : zones.features).map((z) => zoneRating(z, now))
  const order = (r: ZoneRating) => r.level ?? 0
  const ratings = own ? list : [...list].sort((a, b) => order(b) - order(a))
  return { onRoute: !!own, ratings }
}

/**
 * Whether today's ratings say anything about the trip's day. They're
 * today's; a trip on a later day gets a note to check that morning's, and
 * a trip already past gets nothing, since today's rating isn't its rating.
 * Dates are the trip's local "YYYY-MM-DD".
 */
export function ratingDay(tripDate: string | null, now: Date): 'today' | 'later' | 'past' {
  if (!tripDate) return 'today'
  const today = localDate(now)
  return tripDate === today ? 'today' : tripDate > today ? 'later' : 'past'
}

const localDate = (d: Date) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`

// An expired rating's fill: the feed's grey. A zone the center doesn't
// rate is filled blue instead, so the two never look alike.
export const NO_RATING_COLOR = '#888888'
export const UNRATED_COLOR = '#6f9cf7'

/**
 * The layer as the Conditions map draws it at `now`: each zone keeps the
 * feed's own properties and gains what's drawn from them. An expired rating
 * is drawn grey, a zone with no rating blue, and Extreme gets the thick red outline
 * Avalanche.org's style guide asks for. `cs_index` finds the zone's
 * original properties again (MapLibre flattens nested ones).
 */
export function zonesForMap(fc: ForecastZones, now: Date): ForecastZones {
  return {
    ...fc,
    features: fc.features.map((f, i) => {
      const r = zoneRating(f, now)
      return {
        ...f,
        properties: {
          ...f.properties,
          cs_index: i,
          cs_level: r.level ?? -1,
          cs_fill: r.level ? f.properties.color : r.expired ? NO_RATING_COLOR : UNRATED_COLOR,
          cs_expired: r.expired,
          cs_extreme: r.level === 5,
        },
      }
    }),
  }
}

/** How many zones have an avalanche warning out (an expired one doesn't count). */
export const warningCount = (fc: ForecastZones, now: Date) => fc.features.filter((f) => zoneRating(f, now).warning).length

/** How many zones carry a rating that ran out, with the next not in yet. */
export const expiredCount = (fc: ForecastZones, now: Date) => fc.features.filter((f) => zoneRating(f, now).expired).length

/** A layer time on the zone's own clock, 24-hour, with its zone: "11/21 06:55 MST". */
export function zoneClock(d: Date, timeZone: string): string {
  const opts: Intl.DateTimeFormatOptions = { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit', hourCycle: 'h23', timeZoneName: 'short' }
  try {
    return d.toLocaleString('en-US', { ...opts, timeZone }).replace(',', '')
  } catch {
    return d.toLocaleString('en-US', opts).replace(',', '')
  }
}
