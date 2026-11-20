import { useId, useMemo, useState } from 'react'
import { SLOPE, drop, round10, runoutEnd } from '../api/energyLine'

// TN-01's figure 1: a made-up slope profile with the energy line drawn down
// from the start zone at an alpha angle the reader picks, and where the
// avalanche runs out against a skin track in the valley. It's a full-width
// band of its section card (head, plot, readings, caption), not a card of
// its own.

const X0 = 60
const Y0 = 56
const S = 0.31
const BOTTOM = 318
const px = (x: number) => X0 + x * S
const py = (d: number) => Y0 + d * S
const n = (v: number) => v.toFixed(1)
const metres = (m: number) => `${round10(m).toLocaleString('en-US')} m`

function line(from: number, to: number) {
  const pts: string[] = []
  for (let x = from; x <= to; x += 10) pts.push(`${n(px(x))} ${n(py(drop(x)))}`)
  return pts.length ? `M${pts.join(' L')}` : ''
}

export default function EnergyLineFigure() {
  const [alpha, setAlpha] = useState(23)
  const id = useId()
  const ground = useMemo(() => line(0, SLOPE.maxX), [])

  const end = runoutEnd(alpha)
  const rad = (alpha * Math.PI) / 180
  const r = 60
  const ex = px(end)
  const ey = py(drop(end))
  const hits = end >= SLOPE.trackX
  const tx = px(SLOPE.trackX)
  const ty = py(drop(SLOPE.trackX))
  const bx = px(SLOPE.betaX)
  const by = py(drop(SLOPE.betaX))

  return (
    <figure className="tn-figure" aria-labelledby={`${id}-cap`}>
      <div className="tn-fig-frame">
        <div className="tn-figure-head">
          <span className="tn-code">FIG. 1</span>
          <span className="tn-figure-title">Energy line</span>
          <label className="tn-slider">
            <span>Alpha</span>
            <input
              type="range"
              min={18}
              max={32}
              step={1}
              value={alpha}
              onChange={(e) => setAlpha(Number(e.target.value))}
              aria-describedby={`${id}-cap`}
            />
            <output>{alpha}°</output>
          </label>
        </div>
        <div className="tn-figure-body">
          <svg className="tn-alpha" viewBox="0 0 760 330" role="img" aria-labelledby={`${id}-title`}>
            <title id={`${id}-title`}>A slope profile with an energy line drawn from the start zone at {alpha}°.</title>
            <defs>
              <pattern id={`${id}-hatch`} width="8" height="8" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
                <rect width="8" height="8" fill="var(--surface)" />
                <line x1="0" y1="0" x2="0" y2="8" stroke="var(--line)" strokeWidth="3" />
              </pattern>
            </defs>
            <path d={`${ground} L${px(SLOPE.maxX)} ${BOTTOM} L${px(0)} ${BOTTOM} Z`} fill={`url(#${id}-hatch)`} />
            <path d={ground} fill="none" stroke="var(--ink)" strokeWidth="2.5" strokeLinejoin="round" />
            <path d={line(0, SLOPE.startZoneX)} fill="none" stroke="var(--problem-4)" strokeWidth="9" strokeLinecap="round" />
            <path
              className="tn-anim"
              d={line(SLOPE.startZoneX, end)}
              fill="none"
              stroke="var(--danger)"
              strokeWidth="9"
              strokeLinecap="round"
              opacity="0.5"
            />
            <line
              className="tn-anim"
              x1={px(0)}
              y1={py(0)}
              x2={ex}
              y2={py(end * Math.tan(rad))}
              stroke="var(--ink)"
              strokeWidth="1.6"
              strokeDasharray="7 6"
            />
            <line x1={px(0)} y1={py(0)} x2={px(420)} y2={py(0)} stroke="var(--ink-3)" strokeWidth="1" />
            <path
              d={`M${px(0) + r} ${py(0)} A${r} ${r} 0 0 1 ${n(px(0) + r * Math.cos(rad))} ${n(py(0) + r * Math.sin(rad))}`}
              fill="none"
              stroke="var(--ink)"
              strokeWidth="1.4"
            />
            <text x={px(0) + r + 8} y={py(0) + 16} className="tn-svg-mono">
              α
            </text>
            <line x1={bx} x2={bx} y1={by - 6} y2={by - 70} stroke="var(--ink-3)" strokeDasharray="2 4" />
            <text x={bx + 6} y={by - 60} className="tn-svg-note">
              β point · slope eases under 10°
            </text>
            <g className="tn-anim">
              <line x1={ex} x2={ex} y1={ey - 6} y2={ey - 40} stroke="var(--danger)" strokeWidth="1.5" />
              <circle cx={ex} cy={ey} r="5" fill="var(--danger)" />
              <text x={Math.min(ex - 36, 660)} y={ey - 46} className="tn-svg-label" fill="var(--danger)">
                Runout ends
              </text>
            </g>
            <circle cx={tx} cy={ty} r="6" fill={hits ? 'var(--danger)' : 'var(--surface)'} stroke="var(--ink)" strokeWidth="1.5" />
            <text x={tx - 40} y={ty + 26} className="tn-svg-label">
              Your skin track
            </text>
            <text x="64" y="44" className="tn-svg-label">
              Start zone · 38°
            </text>
          </svg>
        </div>
        <dl className="tn-figure-foot">
          <div>
            <dt>Reach from the top</dt>
            <dd>{metres(end)}</dd>
          </div>
          <div>
            <dt>Past the slope’s foot</dt>
            <dd>
              {metres(Math.max(0, end - SLOPE.footX))} <small>beyond the 38° slope</small>
            </dd>
          </div>
          <div>
            <dt>Your skin track</dt>
            <dd className={hits ? 'is-hit' : undefined} aria-live="polite">
              {hits ? 'In the path' : `Clear by ${metres(SLOPE.trackX - end)}`}{' '}
              <small>{hits ? 'the runout crosses it' : 'at this alpha'}</small>
            </dd>
          </div>
        </dl>
      </div>
      <figcaption id={`${id}-cap`} className="tn-caption">
        A made-up 470 m slope at 38°, a short 20° apron, then a gentle valley floor. The skin track crosses the valley 1,650 m out from the
        top. At 23° the avalanche stops about 140 m short of it; at 21° it runs across it. Same slope, same snow, two degrees.
      </figcaption>
    </figure>
  )
}
