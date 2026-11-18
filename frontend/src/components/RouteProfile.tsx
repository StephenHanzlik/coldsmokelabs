import { PointerEvent, useId, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { FT_PER_M, ProfilePoint } from '../api/routeFile'

// The route's elevation profile: distance along the foot in miles, elevation
// up the left in feet. Hovering reads off the distance and elevation. An
// overlay profile (the planned route under a recorded track, in Reflect) is
// drawn dashed behind it on the same scales. Plan's weather on the route adds
// the freezing level (a dashed line, with the ground above it tinted snow
// blue) and marks for its forecast points (summit filled, mid-route half,
// trailhead open; the one the chart shows larger); a freezing level off the
// chart isn't drawn.

const HEIGHT = 156
const PAD = { left: 52, right: 12, top: 10, bottom: 24 }
const MI = 1609.344

const fmtFt = (ft: number) => Math.round(ft).toLocaleString('en-US')

// A round step that gives about `target` ticks across `span`.
function niceStep(span: number, target: number, steps: number[]): number {
  return steps.find((s) => span / s <= target) ?? steps[steps.length - 1]
}

export function useWidth<T extends HTMLElement>() {
  const ref = useRef<T>(null)
  const [width, setWidth] = useState(0)
  useLayoutEffect(() => {
    const el = ref.current
    if (!el) return
    const ro = new ResizeObserver(([entry]) => setWidth(Math.round(entry.contentRect.width)))
    ro.observe(el)
    return () => ro.disconnect()
  }, [])
  return [ref, width] as const
}

// Shared scales for a profile and an optional overlay.
function extent(points: ProfilePoint[], overlay: ProfilePoint[]) {
  const all = [...points, ...overlay]
  const ft = all.map((p) => p.eleM * FT_PER_M)
  const minFt = ft.reduce((a, b) => Math.min(a, b))
  const maxFt = ft.reduce((a, b) => Math.max(a, b))
  const lastMi = (ps: ProfilePoint[]) => (ps.length ? ps[ps.length - 1].distM / MI : 0)
  return { minFt, maxFt, totalMi: Math.max(lastMi(points), lastMi(overlay)) }
}

/** A point marked on the profile, such as a forecast band's place on the route. */
export interface ProfileMark {
  key: string
  distM: number
  ft: number
  className: string
}

export default function RouteProfile({
  points,
  overlay = [],
  freezingFt = null,
  marks = [],
}: {
  points: ProfilePoint[]
  overlay?: ProfilePoint[]
  freezingFt?: number | null
  marks?: ProfileMark[]
}) {
  const [wrapRef, width] = useWidth<HTMLDivElement>()
  const clipId = useId()
  const [hover, setHover] = useState<number | null>(null)

  const geo = useMemo(() => {
    if (points.length < 2) return null
    const ft = points.map((p) => p.eleM * FT_PER_M)
    const { minFt, maxFt, totalMi } = extent(points, overlay.length >= 2 ? overlay : [])
    const pad = Math.max(80, (maxFt - minFt) * 0.08)
    return { ft, lo: minFt - pad, hi: maxFt + pad, totalMi, minFt, maxFt }
  }, [points, overlay])

  if (!geo) return null

  const innerW = Math.max(0, width - PAD.left - PAD.right)
  const innerH = HEIGHT - PAD.top - PAD.bottom
  const x = (mi: number) => PAD.left + (geo.totalMi > 0 ? (mi / geo.totalMi) * innerW : 0)
  const y = (ft: number) => PAD.top + (1 - (ft - geo.lo) / (geo.hi - geo.lo)) * innerH

  const line = points.map((p, i) => `${i ? 'L' : 'M'}${x(p.distM / MI).toFixed(1)} ${y(geo.ft[i]).toFixed(1)}`).join(' ')
  const lastX = x(points[points.length - 1].distM / MI)
  const area = `${line} L${lastX.toFixed(1)} ${PAD.top + innerH} L${PAD.left} ${PAD.top + innerH} Z`
  const overlayLine =
    overlay.length >= 2
      ? overlay.map((p, i) => `${i ? 'L' : 'M'}${x(p.distM / MI).toFixed(1)} ${y(p.eleM * FT_PER_M).toFixed(1)}`).join(' ')
      : null

  const yStep = niceStep(geo.hi - geo.lo, 4, [50, 100, 200, 250, 500, 1000, 2000, 5000])
  const yTicks: number[] = []
  for (let t = Math.ceil(geo.lo / yStep) * yStep; t <= geo.hi; t += yStep) yTicks.push(t)
  const xStep = niceStep(geo.totalMi, Math.max(3, innerW / 70), [0.1, 0.25, 0.5, 1, 2, 5, 10, 20])
  const xTicks: number[] = []
  for (let t = 0; t <= geo.totalMi + 1e-9; t += xStep) xTicks.push(Math.round(t * 100) / 100)

  const totalMi = geo.totalMi
  function onMove(e: PointerEvent<SVGSVGElement>) {
    const rect = e.currentTarget.getBoundingClientRect()
    const mi = ((e.clientX - rect.left - PAD.left) / innerW) * totalMi
    if (mi < 0 || mi > totalMi) return setHover(null)
    let best = 0
    for (let i = 1; i < points.length; i++) {
      if (Math.abs(points[i].distM / MI - mi) < Math.abs(points[best].distM / MI - mi)) best = i
    }
    setHover(best)
  }

  const hp = hover !== null ? points[hover] : null
  const hFt = hover !== null ? geo.ft[hover] : 0
  const hx = hp ? x(hp.distM / MI) : 0
  const readout = hp ? `${(hp.distM / MI).toFixed(1)} mi · ${fmtFt(hFt)} ft` : ''
  const readoutW = readout.length * 6.6 + 14
  const readoutX = Math.min(Math.max(hx - readoutW / 2, PAD.left), PAD.left + innerW - readoutW)

  const fl = freezingFt != null && freezingFt > geo.lo && freezingFt < geo.hi ? freezingFt : null
  // The label sits above the line at an end where the ground is below it, so
  // it reads in open sky rather than over the profile: the right end if it can.
  const flRight = fl == null || geo.ft[geo.ft.length - 1] < fl || geo.ft[0] >= fl
  const flLabel = fl != null ? `Freezing level ${fmtFt(fl)} ft` : ''
  const flLabelW = flLabel.length * 6.4
  const label =
    `Elevation profile: ${geo.totalMi.toFixed(1)} miles, from ${fmtFt(geo.minFt)} to ${fmtFt(geo.maxFt)} feet` +
    (fl != null ? `, freezing level ${fmtFt(fl)} feet.` : '.')

  return (
    <div className="route-profile" ref={wrapRef}>
      {width > 0 && (
        <svg width={width} height={HEIGHT} role="img" aria-label={label} onPointerMove={onMove} onPointerLeave={() => setHover(null)}>
          <rect x={PAD.left} y={PAD.top} width={innerW} height={innerH} fill="#fff" />
          {yTicks.map((t) => (
            <g key={t}>
              <line x1={PAD.left} x2={PAD.left + innerW} y1={y(t)} y2={y(t)} className="rp-grid" />
              <text x={PAD.left - 6} y={y(t) + 4} textAnchor="end" className="rp-tick">
                {fmtFt(t)}
              </text>
            </g>
          ))}
          {xTicks.map((t, i) => (
            <text key={t} x={x(t)} y={HEIGHT - 6} textAnchor={i === 0 ? 'start' : 'middle'} className="rp-tick">
              {i === 0 ? '0 mi' : t}
            </text>
          ))}
          {overlayLine && <path d={overlayLine} className="rp-overlay" />}
          <path d={area} className="rp-area" />
          {fl != null && (
            <>
              <defs>
                <clipPath id={clipId}>
                  <rect x={PAD.left} y={PAD.top} width={innerW} height={Math.max(0, y(fl) - PAD.top)} />
                </clipPath>
              </defs>
              <path d={area} className="rp-snow" clipPath={`url(#${clipId})`} />
            </>
          )}
          <path d={line} className="rp-line" />
          {fl != null && (
            <g>
              <line x1={PAD.left} x2={PAD.left + innerW} y1={y(fl)} y2={y(fl)} className="rp-freeze" />
              {/* A chip behind the label, so the ground line never runs through it. */}
              <rect
                x={flRight ? PAD.left + innerW - 10 - flLabelW : PAD.left + 2}
                y={y(fl) - 18}
                width={flLabelW + 8}
                height={15}
                rx={2}
                className="rp-freeze-chip"
              />
              <text
                x={flRight ? PAD.left + innerW - 6 : PAD.left + 6}
                y={y(fl) - 5}
                textAnchor={flRight ? 'end' : 'start'}
                className="rp-freeze-label"
              >
                {flLabel}
              </text>
            </g>
          )}
          <rect x={PAD.left} y={PAD.top} width={innerW} height={innerH} className="rp-frame" />
          {marks.map((m) => {
            const cx = x(m.distM / MI)
            const cy = y(m.ft)
            const r = m.className.includes('is-picked') ? 6 : 4.5
            return (
              <g key={m.key} className={`rp-mark ${m.className}`}>
                <circle cx={cx} cy={cy} r={r} />
                {/* Mid-route: the left half filled, like its chip. */}
                {m.className.includes('is-mid') && <path className="rp-mark-half" d={`M${cx} ${cy - r}A${r} ${r} 0 0 0 ${cx} ${cy + r}Z`} />}
              </g>
            )
          })}
          {hp && (
            <g pointerEvents="none">
              <line x1={hx} x2={hx} y1={PAD.top} y2={PAD.top + innerH} className="rp-cursor" />
              <circle cx={hx} cy={y(hFt)} r={4} className="rp-dot" />
              <rect x={readoutX} y={PAD.top + 4} width={readoutW} height={20} rx={2} className="rp-readout-bg" />
              <text x={readoutX + 7} y={PAD.top + 18} className="rp-readout">
                {readout}
              </text>
            </g>
          )}
        </svg>
      )}
    </div>
  )
}

// A small two-line profile for the graphite overview card: the main route
// solid, the overlay dashed, on shared scales. Decorative; the card's rows
// carry the numbers.
export function RouteSparkline({ points, overlay = [] }: { points: ProfilePoint[]; overlay?: ProfilePoint[] }) {
  if (points.length < 2) return null
  const W = 300
  const H = 54
  const o = overlay.length >= 2 ? overlay : []
  const { minFt, maxFt, totalMi } = extent(points, o)
  const span = Math.max(1, maxFt - minFt)
  const x = (p: ProfilePoint) => ((p.distM / MI) / (totalMi || 1)) * W
  const y = (p: ProfilePoint) => 4 + (1 - (p.eleM * FT_PER_M - minFt) / span) * (H - 8)
  const path = (ps: ProfilePoint[]) => ps.map((p, i) => `${i ? 'L' : 'M'}${x(p).toFixed(1)} ${y(p).toFixed(1)}`).join(' ')
  const main = path(points)
  return (
    <svg className="ov-sparkline" viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" aria-hidden="true">
      {o.length > 0 && <path d={path(o)} className="ov-spark-overlay" />}
      <path d={`${main} L${x(points[points.length - 1]).toFixed(1)} ${H} L0 ${H} Z`} className="ov-spark-area" />
      <path d={main} className="ov-spark-line" />
    </svg>
  )
}
