import { PointerEvent, useMemo, useState } from 'react'
import type { Hourly } from '../api/types'
import { compassPoint } from '../map/conditionLayers'
import { ChartAnchor, chartHours, columnHeads, hourLabel, windowTotals } from '../map/forecastChart'
import { useWidth } from './RouteProfile'

// The forecast chart both forecast cards share: 72 hours before an anchor
// and 72 after it, left to right, in six 24-hour columns with the anchor's
// on the well. Snow every three hours in snow blue (rain grey, drawn at ten
// times its depth so it shows), the totals for the 72 hours before, the
// anchor's 24, and the 48 after; temperature against a dashed 32 °F; and
// the wind's direction and top gust along the foot. Hovering reads off an
// hour, as the route profile does.

const BAR_HOURS = 3
const RAIN_SCALE = 10

export default function ForecastChart({
  hourly,
  anchor,
  mode,
  anchorLabel,
  label,
}: {
  hourly: Hourly
  /** Local time the chart is counted from: the trip day's midnight, or now. */
  anchor: string
  mode: ChartAnchor
  /** The anchor's column: "Trip day", "Next 24 h". */
  anchorLabel: string
  /** What the chart shows, in words, for screen readers. */
  label: string
}) {
  const [ref, width] = useWidth<HTMLDivElement>()
  const [hover, setHover] = useState<number | null>(null)
  const hours = useMemo(() => chartHours(hourly, anchor), [hourly, anchor])
  const heads = useMemo(() => columnHeads(anchor, mode), [anchor, mode])
  const totals = useMemo(() => windowTotals(hours), [hours])
  const byT = useMemo(() => new Map(hours.map((h) => [h.t, h])), [hours])

  const W = Math.max(width, 240)
  const roomy = W >= 600
  const left = 32
  const right = 6
  const headH = 28
  const precipH = roomy ? 80 : 66
  const tempH = roomy ? 58 : 48
  const windH = 24
  const gap = 8
  const yPrecip = headH
  const yTemp = yPrecip + precipH + gap
  const yWind = yTemp + tempH + gap
  const H = yWind + windH
  const x = (t: number) => left + ((t + 72) / 144) * (W - left - right)

  const bars = useMemo(() => {
    const out: { t: number; snow: number; rain: number }[] = []
    for (let t = -72; t < 72; t += BAR_HOURS) {
      let snow = 0
      let rain = 0
      for (let k = t; k < t + BAR_HOURS; k++) {
        const h = byT.get(k)
        if (h) {
          snow += h.snow
          rain += h.rain * RAIN_SCALE
        }
      }
      out.push({ t, snow, rain })
    }
    return out
  }, [byT])
  const maxBar = Math.max(1.2, ...bars.map((b) => b.snow + b.rain))
  const barH = (v: number) => (v / maxBar) * (precipH - 18)

  const temps = hours.map((h) => h.temp).filter((v): v is number => v != null)
  const tLo = Math.min(...temps, 30) - 2
  const tHi = Math.max(...temps, 34) + 2
  const ty = (v: number) => yTemp + tempH - ((v - tLo) / (tHi - tLo)) * tempH
  // One path, lifted over any hour without a temperature.
  let tempPath = ''
  let pen = false
  for (let t = -72; t < 72; t++) {
    const v = byT.get(t)?.temp
    if (v == null) {
      pen = false
      continue
    }
    tempPath += `${pen ? 'L' : 'M'}${x(t + 0.5).toFixed(1)} ${ty(v).toFixed(1)}`
    pen = true
  }
  const tempTicks = temps.length ? [Math.max(...temps), Math.min(...temps)].filter((v, i, a) => Math.abs(v - 32) >= 5 && a.indexOf(v) === i) : []

  // A gust every 6, 12, or 24 hours: as often as each label (an arrow and
  // two or three figures) has about 30 px to itself, so they never run
  // together on a phone.
  const slotW = (hours: number) => ((W - left - right) * hours) / 144
  const windEvery = slotW(6) >= 30 ? 6 : slotW(12) >= 30 ? 12 : 24
  const winds: { t: number; dir: number | null; gust: number }[] = []
  for (let t = -72; t < 72; t += windEvery) {
    const span = hours.filter((h) => h.t >= t && h.t < t + windEvery && h.gust != null)
    if (!span.length) continue
    const top = span.reduce((a, h) => (h.gust! > a.gust! ? h : a))
    winds.push({ t: t + windEvery / 2, dir: byT.get(t + windEvery / 2)?.dir ?? top.dir, gust: top.gust! })
  }

  const lastT = hours.length ? hours[hours.length - 1].t : -73
  const windows = [
    { from: -72, total: totals.before, suffix: mode === 'day' ? 'in 72 h' : 'past 72 h' },
    { from: 0, total: totals.anchor, suffix: '' },
    { from: 24, total: totals.after, suffix: '' },
  ]

  const onMove = (e: PointerEvent<SVGSVGElement>) => {
    const r = e.currentTarget.getBoundingClientRect()
    const t = Math.floor(((e.clientX - r.left - left) / (W - left - right)) * 144 - 72)
    setHover(byT.has(t) ? t : null)
  }
  const hh = hover == null ? null : byT.get(hover) ?? null
  const readout =
    hh &&
    [
      hourLabel(anchor, hh.t, mode),
      hh.snow >= 0.05 ? `${hh.snow.toFixed(1)}″ snow` : hh.rain >= 0.005 ? `${hh.rain.toFixed(2)}″ rain` : null,
      hh.temp != null ? `${hh.temp}°` : null,
      hh.wind != null ? `${hh.dir != null ? `${compassPoint(hh.dir)} ` : ''}${hh.wind}${hh.gust != null ? ` g${hh.gust}` : ''}` : null,
    ]
      .filter(Boolean)
      .join(' · ')
  const readoutW = readout ? readout.length * 6.4 + 12 : 0
  const readoutX = hh ? Math.min(Math.max(x(hh.t + 0.5) - readoutW / 2, left), W - right - readoutW) : 0

  return (
    <div className="fc-chart" ref={ref}>
      {width > 0 && (
        <svg
          width={W}
          height={H}
          role="img"
          aria-label={`${label} Hourly snow, temperature, and wind from 72 hours before to 72 hours after.`}
          onPointerMove={onMove}
          onPointerLeave={() => setHover(null)}
        >
          <rect className="fc-c-anchor" x={x(0)} y={0} width={x(24) - x(0)} height={H} />
          {heads.map((c, i) => {
            const cx = (x(i * 24 - 72) + x(i * 24 - 48)) / 2
            const isAnchor = i === 3
            // On a phone a column can't hold "Trip day" or "Next 24 h" in
            // bold. For a trip, the day's name heads it, and the label goes
            // small underneath; for now, it reads "0–24 ahead" like the rest,
            // and "h ahead" is too wide, so the hours go.
            const tight = x(24) - x(0) < 64
            const head = isAnchor && !tight ? anchorLabel : c.head
            const short = tight && mode === 'now' ? c.sub.replace(/^h /, '') : c.sub
            const sub = !isAnchor ? short : mode === 'day' ? (tight ? anchorLabel : c.head) : tight ? short : '0–24 h'
            return (
              <g key={i}>
                <text className="fc-c-head" x={cx} y={11} textAnchor="middle">
                  {head}
                </text>
                <text className="fc-c-sub" x={cx} y={23} textAnchor="middle">
                  {sub}
                </text>
              </g>
            )
          })}
          {/* The day lines stop above the gust row, so no line runs through a gust. */}
          {[-48, -24, 24, 48].map((t) => (
            <line key={t} className="fc-c-day" x1={x(t)} x2={x(t)} y1={headH} y2={yWind - 2} />
          ))}
          <line className="fc-c-split" x1={x(0)} x2={x(0)} y1={0} y2={yWind - 2} />
          <line className="fc-c-rule" x1={left} x2={W - right} y1={headH} y2={headH} />

          <text className="fc-c-axis" x={left - 5} y={yPrecip + 12} textAnchor="end">
            Snow
          </text>
          {bars.map((b) => {
            const bw = Math.max(1, x(b.t + BAR_HOURS) - x(b.t) - 1)
            const sh = barH(b.snow)
            const rh = barH(b.rain)
            return (
              <g key={b.t}>
                {sh > 0.4 && <rect className="fc-c-snow" x={x(b.t) + 0.5} y={yPrecip + precipH - sh} width={bw} height={sh} />}
                {rh > 0.4 && <rect className="fc-c-rain" x={x(b.t) + 0.5} y={yPrecip + precipH - sh - rh} width={bw} height={rh} />}
              </g>
            )
          })}
          <line className="fc-c-base" x1={left} x2={W - right} y1={yPrecip + precipH} y2={yPrecip + precipH} />
          {windows.map(({ from, total, suffix }) => {
            if (total.hours === 0) return null
            const snow = total.snow >= 0.1 ? `${total.snow < 10 ? total.snow.toFixed(1) : Math.round(total.snow)}″` : null
            // The anchor's day is one column: too narrow for the words on a phone.
            const none = from === 0 && x(24) - x(0) < 72 ? '0″' : 'No snow'
            return (
              <text key={from} className={`fc-c-total${snow ? '' : ' is-none'}`} x={x(from) + 5} y={yPrecip + 13}>
                {snow ?? none}
                {snow && suffix && <tspan className="fc-c-total-label"> {suffix}</tspan>}
              </text>
            )
          })}
          {lastT < 66 && (
            <text className="fc-c-beyond" x={x(lastT + 1) + 5} y={yPrecip + precipH - 6}>
              Beyond the forecast
            </text>
          )}

          <line className="fc-c-freeze" x1={left} x2={W - right} y1={ty(32)} y2={ty(32)} />
          <text className="fc-c-axis is-freeze" x={left - 5} y={ty(32) + 3.5} textAnchor="end">
            32°
          </text>
          {tempTicks.map((v) => (
            <text key={v} className="fc-c-axis" x={left - 5} y={ty(v) + 3.5} textAnchor="end">
              {v}°
            </text>
          ))}
          <path className="fc-c-temp" d={tempPath} />

          <text className="fc-c-axis" x={left - 5} y={yWind + 15} textAnchor="end">
            Gust
          </text>
          {winds.map((w) => (
            <g key={w.t} transform={`translate(${x(w.t)}, ${yWind + 11})`}>
              {w.dir != null && (
                <g transform={`rotate(${(w.dir + 180) % 360}) translate(-6,-6)`}>
                  <path className="fc-c-arrow" d="M6 10V2M3.3 4.7 6 2l2.7 2.7" />
                </g>
              )}
              <text className={`fc-c-gust${w.gust >= 40 ? ' is-strong' : ''}`} x={9} y={4}>
                {w.gust}
              </text>
            </g>
          ))}

          {hh && (
            <g className="fc-c-cursor" pointerEvents="none">
              <line x1={x(hh.t + 0.5)} x2={x(hh.t + 0.5)} y1={headH} y2={H} />
              {hh.temp != null && <circle cx={x(hh.t + 0.5)} cy={ty(hh.temp)} r={3} />}
              <rect className="fc-c-readout-bg" x={readoutX} y={yPrecip + 18} width={readoutW} height={17} rx={2} />
              <text className="fc-c-readout" x={readoutX + 6} y={yPrecip + 30}>
                {readout}
              </text>
            </g>
          )}
        </svg>
      )}
      <p className="fc-key" aria-hidden="true">
        <span>
          <i className="fc-key-snow" />
          Snow
        </span>
        <span>
          <i className="fc-key-rain" />
          Rain, at 10× depth
        </span>
        <span>
          <i className="fc-key-temp" />
          Temperature
        </span>
        <span>
          <i className="fc-key-freeze" />
          32°F
        </span>
      </p>
    </div>
  )
}
