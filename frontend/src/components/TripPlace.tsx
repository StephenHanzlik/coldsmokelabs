import { avalancheCenter } from '../api/avalancheCenters'
import { stateName } from '../api/states'
import Icon from './Icon'

// Where a trip is: its state, then its avalanche center. Every place that
// names a trip's state names its center beside it. The app carries no
// center's forecast, so nothing here calls the center a forecast, which would
// suggest the roses beside it came from one.

// The center as forecasters write it (CAIC), its full name on hover.
export function CenterAbbr({ id }: { id: string | null | undefined }) {
  const c = avalancheCenter(id)
  if (!c) return null
  return (
    <abbr className="center-abbr" title={c.name}>
      {c.abbr}
    </abbr>
  )
}

// "Colorado · CAIC", or just the state when the trip has no center.
export function TripPlace({ state, center, empty = 'No state' }: { state: string | null; center?: string | null; empty?: string }) {
  const c = avalancheCenter(center)
  return (
    <>
      {stateName(state) ?? empty}
      {c && (
        <>
          {' · '}
          <CenterAbbr id={c.id} />
        </>
      )}
    </>
  )
}

// The center's abbreviation, linked to its own site in a new tab.
export function CenterLink({ id }: { id: string | null | undefined }) {
  const c = avalancheCenter(id)
  if (!c) return null
  return (
    <a className="source-link" href={c.url} target="_blank" rel="noopener noreferrer" title={c.name}>
      {c.abbr}
      <Icon name="external" size={11} />
      <span className="sr-only"> ({c.name}, opens in a new tab)</span>
    </a>
  )
}
