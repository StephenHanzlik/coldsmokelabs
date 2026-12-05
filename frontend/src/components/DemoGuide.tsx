import { useState } from 'react'
import { IS_DEMO, clearDemo, demoKey, enterDemo, leaveDemo } from '../api/demo'
import Icon, { IconName } from './Icon'

// The demo's guide: one graphite card at the top of each part of the app,
// saying what it's for and the one thing to try. Each shows until it's
// closed, once per browser; starting the demo over brings them back. Only
// the demo shows them (api/demo.ts).

export type GuideId = 'trips' | 'plan' | 'tour' | 'reflect' | 'conditions' | 'route-planner' | 'vertex'

interface Guide {
  icon: IconName
  title: string
  body: string
}

// Touch screens tap; a mouse clicks.
const ACT = typeof window !== 'undefined' && window.matchMedia?.('(pointer: coarse)').matches ? 'Tap' : 'Click'

const GUIDES: Record<GuideId, Guide> = {
  trips: {
    icon: 'mark',
    title: 'Four sample trips, one in each phase',
    body: 'Each trip goes from Plan to Tour to Reflect, and ends submitted as one connected record. Open Berthoud Pass to see a plan before the day, or Red Lady Bowl to see where it all ends up.',
  },
  plan: {
    icon: 'phase-plan',
    title: 'Plan: the thinking, done at home',
    body: 'Work through the group, the forecast, the avalanche problems, and the terrain, then sign off when the group agrees. The map shows the route, the slopes to avoid, and the turnaround, drawn in the Route planner.',
  },
  tour: {
    icon: 'phase-tour',
    title: 'Tour: the day, written up',
    body: `Back home, enter what you noted in the field: weather, red flags, snow pits, and tests. ${ACT} the map to place each entry where it happened, over the route and the GPS track.`,
  },
  reflect: {
    icon: 'phase-reflect',
    title: 'Reflect: what the day taught',
    body: 'Sum up the day, tie each decision to the entries behind it, and write down the lesson. Submit it, and the plan, the field record, and the reflection stay together as one trip.',
  },
  conditions: {
    icon: 'pin',
    title: 'Conditions: one map, three layers',
    body: `${ACT} anywhere for a forecast at that spot’s elevation, or switch to the avalanche forecast or SNOTEL. In the demo, the avalanche zones are live; the weather and SNOTEL readings are mock data. Create a free account to see real SNOTEL and weather data.`,
  },
  'route-planner': {
    icon: 'route',
    title: 'Route planner: draw the day',
    body: `${ACT} to draw a route, or load a GPX file. Read its slope angles, its profile, and the weather forecast at the trailhead, mid-route, and summit, then start a trip and it becomes the plan’s route. The demo’s weather is made up.`,
  },
  vertex: {
    icon: 'mark',
    title: 'Runout modeling: where avalanches could reach the route',
    body: 'Add the avalanche problems and run the model to see the paths that could cross the Red Lady Bowl route. In the demo, every run shows the same sample answer, in seconds. Create a free account to run the real models: we start a Docker container for the model on demand, and it reads the 10 m USGS elevation data around your route. A real run can take up to a few minutes.',
  },
}

const KEY = demoKey('coldsmokelabs.guide.v1')

function readClosed(): GuideId[] {
  try {
    const raw = localStorage.getItem(KEY)
    const v: unknown = raw ? JSON.parse(raw) : []
    return Array.isArray(v) ? (v.filter((x) => typeof x === 'string') as GuideId[]) : []
  } catch {
    return []
  }
}

export default function DemoGuide({ id }: { id: GuideId }) {
  const [closed, setClosed] = useState(readClosed)
  if (!IS_DEMO || closed.includes(id)) return null
  const g = GUIDES[id]
  const close = () => {
    const next = [...closed, id]
    setClosed(next)
    try {
      localStorage.setItem(KEY, JSON.stringify(next))
    } catch {
      // Storage blocked: closed for this page load.
    }
  }
  return (
    <aside className="demo-guide" aria-label={`Demo guide: ${g.title}`}>
      <span className="demo-guide-icon" aria-hidden="true">
        <Icon name={g.icon} size={18} />
      </span>
      <div className="demo-guide-text">
        <h2>{g.title}</h2>
        <p>{g.body}</p>
        {id === 'trips' && (
          // The top bar's Leave demo is hidden on a phone, so the first
          // guide carries the way out, and a way to begin again.
          <p className="demo-guide-actions">
            <button
              type="button"
              onClick={() => {
                clearDemo()
                enterDemo()
              }}
            >
              Start over
            </button>
            <button type="button" onClick={() => leaveDemo('#/')}>
              Leave demo
            </button>
          </p>
        )}
      </div>
      <button type="button" className="demo-guide-close" onClick={close} aria-label="Close this guide">
        <Icon name="x" size={16} />
      </button>
    </aside>
  )
}
