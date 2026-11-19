import { useEffect, useState } from 'react'
import { api } from '../api/client'
import type { Place } from '../api/types'

// Where a map page opens when nothing else says: the profile's city
// (GET /api/conditions/home). The Conditions page and the Route planner both
// open there.

/**
 * How long a map waits for the city before opening on DEFAULT_CENTER. The
 * backend caches the answer, so it's usually back at once; a later one
 * still moves the map, unless someone has moved it first.
 */
export const HOME_WAIT_MS = 1500

/** The profile's city, unless `skip`: undefined while it's looked up, null without one. */
export function useHome(skip: boolean): { home: Place | null | undefined; waited: boolean } {
  const [home, setHome] = useState<Place | null | undefined>(skip ? null : undefined)
  const [waited, setWaited] = useState(skip)
  useEffect(() => {
    if (skip) return
    let live = true
    api.getConditionsHome().then(
      (p) => live && setHome(p),
      () => live && setHome(null),
    )
    const t = setTimeout(() => live && setWaited(true), HOME_WAIT_MS)
    return () => {
      live = false
      clearTimeout(t)
    }
  }, [skip])
  return { home, waited }
}
