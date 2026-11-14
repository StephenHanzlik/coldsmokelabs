import { PointerEvent, useLayoutEffect, useMemo, useRef, useState } from 'react'
import type { ProfilePoint } from '../api/routeFile'
import { BandKey, TreelineBand, bandOf, mToFt } from '../api/treeline'
import { BAND_TINTS } from './Rose'

// The route's elevation profile, shaded by elevation band like the rose's
// rings: above treeline white, near treeline light grey, below treeline
// darker grey. Distance runs along the foot in miles, elevation up the left
// in feet. Hovering reads off the distance, elevation, and band.

const HEIGHT = 156
const PAD = { left: 52, right: 40, top: 10, bottom: 24 }
const MI = 1609.344

const BAND_FILL: Record<BandKey, string> = { ALP: BAND_TINTS[0], NTL: BAND_TINTS[1], BTL: BAND_TINTS[2] }

const fmtFt = (ft: number) => Math.round(ft).toLocaleString('en-US')

// A round step that gives about `target` ticks across `span`.
function niceStep(span: number, target: number, steps: number[]): number {
  return steps.find((s) => span / s <= target) ?? steps[steps.length - 1]
}

function useWidth<T extends HTMLElement>() {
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

export default function RouteProfile({ points, band }: { points: ProfilePoint[]; band: TreelineBand | null }) {
  const [wrapRef, width] = useWidth<HTMLDivElement>()
  const [hover, setHover] = useState<number | null>(null)

  const geo = useMemo(() => {
    if (points.length < 2) return null
    const ft = points.map((p) => mToFt(p.eleM))
    const minFt = ft.reduce((a, b) => Math.min(a, b))
    const maxFt = ft.reduce((a, b) => Math.max(a, b))
    const pad = Math.max(80, (maxFt - minFt) * 0.08)
    return { ft, lo: minFt - pad, hi: maxFt + pad, totalMi: points[points.length - 1].distM / MI, minFt, maxFt }
  }, [points])

  if (!geo) return null

  const innerW = Math.max(0, width - PAD.left - PAD.right)
  const innerH = HEIGHT - PAD.top - PAD.bottom
  const x = (mi: number) => PAD.left + (geo.totalMi > 0 ? (mi / geo.totalMi) * innerW : 0)
  const y = (ft: number) => PAD.top + (1 - (ft - geo.lo) / (geo.hi - geo.lo)) * innerH
  const clampY = (ft: number) => Math.min(PAD.top + innerH, Math.max(PAD.top, y(ft)))

  const line = points.map((p, i) => `${i ? 'L' : 'M'}${x(p.distM / MI).toFixed(1)} ${y(geo.ft[i]).toFixed(1)}`).join(' ')
  const area = `${line} L${x(geo.totalMi).toFixed(1)} ${PAD.top + innerH} L${PAD.left} ${PAD.top + innerH} Z`

  // Band stripes, top to bottom, clipped to the plot.
  const stripes: { key: BandKey; top: number; bottom: number }[] = band
    ? [
        { key: 'ALP' as const, top: clampY(geo.hi), bottom: clampY(band.highFt) },
        { key: 'NTL' as const, top: clampY(band.highFt), bottom: clampY(band.lowFt) },
        { key: 'BTL' as const, top: clampY(band.lowFt), bottom: clampY(geo.lo) },
      ].filter((s) => s.bottom - s.top > 0.5)
    : []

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
  const readout = hp
    ? `${(hp.distM / MI).toFixed(1)} mi · ${fmtFt(hFt)} ft${band ? ` · ${bandOf(hFt, band)}` : ''}`
    : ''
  const readoutW = readout.length * 6.6 + 14
  const readoutX = Math.min(Math.max(hx - readoutW / 2, PAD.left), PAD.left + innerW - readoutW)

  const label = `Elevation profile: ${geo.totalMi.toFixed(1)} miles, from ${fmtFt(geo.minFt)} to ${fmtFt(geo.maxFt)} feet.`

  return (
    <div className="route-profile" ref={wrapRef}>
      {width > 0 && (
        <svg
          width={width}
          height={HEIGHT}
          role="img"
          aria-label={label}
          onPointerMove={onMove}
          onPointerLeave={() => setHover(null)}
        >
          <rect x={PAD.left} y={PAD.top} width={innerW} height={innerH} fill={band ? BAND_TINTS[0] : '#fff'} />
          {stripes.map((s) => (
            <rect key={s.key} x={PAD.left} y={s.top} width={innerW} height={s.bottom - s.top} fill={BAND_FILL[s.key]} />
          ))}
          {yTicks.map((t) => (
            <g key={t}>
              <line x1={PAD.left} x2={PAD.left + innerW} y1={y(t)} y2={y(t)} className="rp-grid" />
              <text x={PAD.left - 6} y={y(t) + 4} textAnchor="end" className="rp-tick">
                {fmtFt(t)}
              </text>
            </g>
          ))}
          {stripes
            .filter((s) => s.bottom - s.top >= 14)
            .map((s) => (
              <text key={s.key} x={PAD.left + innerW + 6} y={(s.top + s.bottom) / 2 + 4} className="rp-band">
                {s.key}
              </text>
            ))}
          {xTicks.map((t, i) => (
            <text key={t} x={x(t)} y={HEIGHT - 6} textAnchor={i === 0 ? 'start' : 'middle'} className="rp-tick">
              {i === 0 ? '0 mi' : t}
            </text>
          ))}
          <path d={area} className="rp-area" />
          <path d={line} className="rp-line" />
          <rect x={PAD.left} y={PAD.top} width={innerW} height={innerH} className="rp-frame" />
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
