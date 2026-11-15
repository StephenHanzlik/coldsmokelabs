import { ChangeEvent, useRef } from 'react'
import { ROUTE_FILE_ACCEPT } from '../api/routeFile'
import type { RouteKind } from '../api/types'
import type { TripRoutes } from '../api/useTripRoutes'
import Icon from './Icon'

// The prompt to add a trip's route files, above its map: the planned route on
// Plan, the GPS track on Ride and Debrief, or both when neither is in yet.
// Each phase shows it only for the routes it expects and the trip lacks, so
// once both are added nothing prompts.

const COPY: Record<'planned' | 'recorded' | 'both', { title: string; body: string }> = {
  planned: {
    title: 'Add your planned route',
    body: 'Draw the route in a mapping tool and add the file. It starts the trip map: Ride’s field record and your GPS track build up on it.',
  },
  recorded: {
    title: 'Add your GPS track if you recorded one',
    body: 'A track from your watch, phone, or GPS app shows where you actually went, over your plan and field record, with your distance, climb, and time.',
  },
  both: {
    title: 'Add your planned route and GPS track',
    body: 'Add the route you planned and, if you recorded the day, your GPS track. They go on the trip map with your field record, so you can see where you went against the plan.',
  },
}

const BUTTON: Record<RouteKind, string> = {
  planned: 'Add planned route',
  recorded: 'Add GPS track',
}

export default function RoutePrompt({ missing, routes }: { missing: RouteKind[]; routes: TripRoutes }) {
  const inputs = { planned: useRef<HTMLInputElement>(null), recorded: useRef<HTMLInputElement>(null) }
  if (missing.length === 0) return null
  const copy = COPY[missing.length > 1 ? 'both' : missing[0]]

  const onFile = (kind: RouteKind) => (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    // Clear the input so picking the same file again still fires a change.
    e.target.value = ''
    if (file) routes.add(kind, file)
  }

  return (
    <div className="route-invite">
      <Icon name="mark" size={18} />
      <div>
        <p className="route-invite-title">{copy.title}</p>
        <p>{copy.body}</p>
        <div className="route-empty">
          {missing.map((kind, i) => (
            <span key={kind} className="route-invite-add">
              <input
                ref={inputs[kind]}
                type="file"
                accept={ROUTE_FILE_ACCEPT}
                onChange={onFile(kind)}
                hidden
                aria-label={`${BUTTON[kind]} (GPX, KML, or GeoJSON)`}
              />
              <button
                type="button"
                className={`btn btn-sm ${i === 0 ? 'btn-primary' : 'btn-quiet'}`}
                onClick={() => inputs[kind].current?.click()}
                disabled={routes.busy !== null}
              >
                <Icon name="plus" size={14} />
                {routes.busy === kind ? 'Saving…' : BUTTON[kind]}
              </button>
            </span>
          ))}
          <span className="help">A GPX, KML, or GeoJSON file. Most tracking apps export GPX.</span>
        </div>
      </div>
    </div>
  )
}
