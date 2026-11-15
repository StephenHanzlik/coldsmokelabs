import { useEffect, useRef } from 'react'
import { api } from './client'
import type { TripRoute } from './types'

// A route saved without elevations comes back with elevation_lookup
// 'pending' while the backend fills them in from the terrain tiles. This
// fetches it again every few seconds until that settles, then hands back the
// updated route. The backend reports a lookup stuck for over three minutes as
// failed, so polling a little past that always ends.

const INTERVAL_MS = 4000
const MAX_TRIES = 50 // about 3.3 minutes

export function usePendingLookup(route: TripRoute | null, onUpdate: (route: TripRoute | null) => void) {
  const update = useRef(onUpdate)
  update.current = onUpdate
  const pending = route?.elevation_lookup === 'pending'

  useEffect(() => {
    if (!route || !pending) return
    let live = true
    let tries = 0
    let timer: ReturnType<typeof setTimeout>

    const tick = async () => {
      tries++
      try {
        const latest = await api.getRoute(route.trip_id, route.kind)
        if (!live) return
        // Settled, replaced, or removed in the meantime: hand it back and stop.
        if (!latest || latest.updated_at !== route.updated_at || latest.elevation_lookup !== 'pending') {
          update.current(latest)
          return
        }
      } catch {
        // A missed poll isn't fatal; try again on the next tick.
      }
      if (live && tries < MAX_TRIES) timer = setTimeout(tick, INTERVAL_MS)
    }
    timer = setTimeout(tick, INTERVAL_MS)
    return () => {
      live = false
      clearTimeout(timer)
    }
    // Restart only for a different route or version, not on every render.
  }, [route?.id, route?.updated_at, pending])
}
