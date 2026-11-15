import { useState } from 'react'
import Icon from './Icon'

// Table or reports: how the Trips page lists trips. One setting for Your
// trips and Community, remembered in this browser.

export type TripsView = 'table' | 'reports'

const VIEW_KEY = 'companion.tripsView'

export function useViewPreference() {
  const [view, setView] = useState<TripsView>(() => {
    try {
      return window.localStorage.getItem(VIEW_KEY) === 'reports' ? 'reports' : 'table'
    } catch {
      return 'table'
    }
  })
  function choose(v: TripsView) {
    setView(v)
    try {
      window.localStorage.setItem(VIEW_KEY, v)
    } catch {
      // Not remembered; the choice still holds for this visit.
    }
  }
  return [view, choose] as const
}

export default function ViewSwitch({ view, onView }: { view: TripsView; onView: (v: TripsView) => void }) {
  return (
    <div className="segmented segmented-sm view-switch" role="group" aria-label="Show trips as">
      <button aria-pressed={view === 'table'} onClick={() => onView('table')}>
        <Icon name="list" size={15} />
        Table
      </button>
      <button aria-pressed={view === 'reports'} onClick={() => onView('reports')}>
        <Icon name="map" size={15} />
        Reports
      </button>
    </div>
  )
}

