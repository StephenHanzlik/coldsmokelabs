import { KeyboardEvent, PointerEvent, useId, useLayoutEffect, useRef, useState } from 'react'
import {
  HARDNESS,
  HARDNESS_STEPS,
  Hardness,
  MAX_DEPTH,
  MIN_THICKNESS,
  grainClassOf,
  hardnessAt,
  hardnessIndex,
  hardnessName,
  layerLabel,
  profileBottom,
  profileSummary,
} from '../api/snowProfile'

// The snow profile plot: depth down the page from the snow surface, hand
// hardness across (harder is a longer bar, growing left from the right-hand
// axis), with each layer's grain form and size in the margin columns.
//
// Pass `edit` to make it the editor: click the open part of the plot to place
// the next layer, drag a layer's left edge to set its hardness and its top or
// bottom line to set depth. Every handle is also a keyboard slider.

export interface PlotLayer {
  id: string
  top: number
  bottom: number
  hardness: Hardness
  grain_form?: string
  grain_size?: string
  concern?: boolean
}

export interface PlotEdit {
  selectedId: string | null
  onSelect: (id: string) => void
  onHardness: (id: string, hardness: Hardness) => void
  // Sets the lower edge of a layer, no deeper than `limit`.
  onBoundary: (id: string, bottom: number, limit: number) => void
  // Adds a layer under the last one, down to `bottom`, no deeper than `limit`.
  onDraw: (bottom: number, hardness: Hardness, limit: number) => void
}

const COL_DEPTH = 30
const GUTTER = 14
const COL_FORM = 56
const COL_SIZE = 32
const HEAD = 22
const FOOT = 26
// 18 hardness stops plus half a stop of air, so "ice" stops short of the axis.
const STOPS = HARDNESS.length + 0.5
const LABEL_GAP = 15
// How close to the ground, in px, a pointer snaps onto it.
const SNAP = 6

type Drag = { kind: 'depth' | 'hardness'; index: number; axisMax: number }
type Focus = { kind: 'depth' | 'hardness'; index: number }

function useWidth() {
  const ref = useRef<HTMLDivElement>(null)
  const [width, setWidth] = useState(0)
  useLayoutEffect(() => {
    const el = ref.current
    if (!el) return
    const measure = () => setWidth(Math.floor(el.clientWidth))
    measure()
    const ro = new ResizeObserver(measure)
    ro.observe(el)
    return () => ro.disconnect()
  }, [])
  return [ref, width] as const
}

// Keeps margin labels at least `gap` apart while staying as close as they can
// to the layer they describe.
function spread(centers: number[], gap: number, lo: number, hi: number): number[] {
  const ys = centers.map((c) => Math.max(lo, Math.min(hi, c)))
  for (let i = 1; i < ys.length; i++) ys[i] = Math.max(ys[i], ys[i - 1] + gap)
  const last = ys.length - 1
  if (last >= 0 && ys[last] > hi) {
    ys[last] = hi
    for (let i = last - 1; i >= 0; i--) ys[i] = Math.min(ys[i], ys[i + 1] - gap)
  }
  return ys
}

// Grain form symbols, one per class, on a 12-unit box. Sub-forms use their
// class symbol.
function GrainSymbol({ code }: { code: string }) {
  switch (grainClassOf(code)?.code) {
    case 'PP':
      return <path d="M6 1.5v9M1.5 6h9" />
    case 'DF':
      return <path d="M3.5 10.5l5-9" />
    case 'RG':
      return <circle cx="6" cy="6" r="2.8" className="sp-solid" />
    case 'FC':
      return <path d="M2 2h8v8H2z" />
    case 'DH':
      return <path d="M1.5 10.5L6 2l4.5 8.5" />
    case 'SH':
      return <path d="M1.5 1.5L6 10l4.5-8.5" />
    case 'MF':
      return <circle cx="6" cy="6" r="3.8" />
    case 'IF':
      return <path d="M1 4h10v4H1z" className="sp-solid" />
    case 'MM':
      return (
        <>
          <circle cx="6" cy="6" r="3.8" />
          <circle cx="6" cy="6" r="1.3" className="sp-solid" />
        </>
      )
    default:
      return null
  }
}

export default function SnowProfilePlot({
  layers,
  snowDepth,
  edit,
  className,
  plotHeight,
}: {
  layers: PlotLayer[]
  snowDepth: number | null
  edit?: PlotEdit
  className?: string
  // Fixes the height of the plot area in px, for a compact read-only figure.
  plotHeight?: number
}) {
  const uid = useId().replace(/:/g, '')
  const [wrapRef, width] = useWidth()
  const svgRef = useRef<SVGSVGElement>(null)
  const bandRefs = useRef(new Map<string, SVGRectElement>())
  const [drag, setDrag] = useState<Drag | null>(null)
  const [focus, setFocus] = useState<Focus | null>(null)
  const [ghost, setGhost] = useState<{ bottom: number; hardness: Hardness } | null>(null)

  const bottom = profileBottom(layers)
  // The scale reads as height above the ground, so it needs a ground that
  // stays put. With a snow depth the plot ends there (or at the layers if they
  // wrongly run deeper). Without one it ends at the last layer, and the editor
  // waits for a snow depth before it places layers: a scale that grew to make
  // room would move the ground and relabel every height already drawn.
  const awaitingDepth = !!edit && snowDepth === null
  const resting = snowDepth !== null ? Math.max(snowDepth, bottom) : bottom || 100
  // The scale holds still while an edge is being dragged.
  const axisMax = drag ? drag.axisMax : resting

  const plotH = edit ? Math.max(300, Math.min(460, axisMax * 3)) : (plotHeight ?? Math.max(200, Math.min(300, axisMax * 3)))
  const height = HEAD + plotH + FOOT
  const px0 = COL_DEPTH
  const px1 = Math.max(px0 + 80, width - GUTTER - COL_FORM - COL_SIZE)
  const plotW = px1 - px0
  const py0 = HEAD
  const py1 = HEAD + plotH
  const formX = px1 + GUTTER
  const sizeX = formX + COL_FORM

  const yOf = (depth: number) => py0 + (depth / axisMax) * plotH
  const xOf = (h: Hardness) => px1 - ((hardnessIndex(h) + 1) / STOPS) * plotW
  // A pointer within a few pixels of the ground means the ground: a click or a
  // drag that lands a pixel short would otherwise leave the pit 1 cm deep.
  const depthAt = (y: number) =>
    snowDepth !== null && Math.abs(y - yOf(snowDepth)) <= SNAP ? snowDepth : Math.round(((y - py0) / plotH) * axisMax)
  const hardnessAtX = (x: number) => hardnessAt(((px1 - x) / plotW) * STOPS - 1)

  const pxPerCm = plotH / axisMax
  const step = [5, 10, 20, 50, 100].find((s) => s * pxPerCm >= 28) ?? 100
  // Round depths down the scale, plus the ground and the bottom of the plot;
  // a round tick too close to one of those gives way to it.
  // The scale reads as height above the ground: 0 at the bottom, the snow
  // surface at the top. Positions are still depths from the surface.
  const ground = snowDepth ?? axisMax
  const heightOf = (depth: number) => Math.round((ground - depth) * 10) / 10
  const marks = [...new Set([0, ground, axisMax])]
  const ticks: number[] = []
  for (let h = step; h < ground; h += step) if (marks.every((m) => Math.abs(m - (ground - h)) * pxPerCm >= 15)) ticks.push(ground - h)
  ticks.push(...marks)

  // Margin labels (grain form and size), nudged apart where layers are thin.
  const labelled = layers.filter((l) => l.grain_form || l.grain_size)
  const labelYs = spread(
    labelled.map((l) => (yOf(l.top) + yOf(l.bottom)) / 2),
    LABEL_GAP,
    py0 + 8,
    py1 - 8,
  )

  const local = (e: { clientX: number; clientY: number }) => {
    const r = svgRef.current!.getBoundingClientRect()
    return { x: e.clientX - r.left, y: e.clientY - r.top }
  }

  // --- Editing ------------------------------------------------------------

  function startDrag(e: PointerEvent<SVGElement>, kind: Drag['kind'], index: number) {
    if (!edit || e.button !== 0) return
    e.currentTarget.setPointerCapture(e.pointerId)
    setDrag({ kind, index, axisMax })
    setGhost(null)
    // Dragging the line between two layers keeps whichever of them is selected.
    const below = layers[index + 1]
    if (!(kind === 'depth' && below && below.id === edit.selectedId)) edit.onSelect(layers[index].id)
  }

  function moveDrag(e: PointerEvent<SVGElement>) {
    if (!edit || !drag) return
    const pt = local(e)
    const layer = layers[drag.index]
    if (drag.kind === 'depth') edit.onBoundary(layer.id, depthAt(pt.y), drag.axisMax)
    else edit.onHardness(layer.id, hardnessAtX(pt.x))
  }

  function endDrag(e: PointerEvent<SVGElement>) {
    if (e.currentTarget.hasPointerCapture(e.pointerId)) e.currentTarget.releasePointerCapture(e.pointerId)
    setDrag(null)
  }

  const dragProps = (kind: Drag['kind'], index: number) => ({
    onPointerDown: (e: PointerEvent<SVGElement>) => startDrag(e, kind, index),
    onPointerMove: moveDrag,
    onPointerUp: endDrag,
    onPointerCancel: endDrag,
  })

  function keyDepth(e: KeyboardEvent, index: number) {
    if (!edit) return
    const big = e.shiftKey ? 5 : 1
    const delta: Record<string, number> = { ArrowDown: big, ArrowRight: big, ArrowUp: -big, ArrowLeft: -big, PageDown: 10, PageUp: -10 }
    if (!(e.key in delta)) return
    e.preventDefault()
    edit.onBoundary(layers[index].id, layers[index].bottom + delta[e.key], MAX_DEPTH)
  }

  function keyHardness(e: KeyboardEvent, index: number) {
    if (!edit) return
    // Left and up make the bar longer: harder.
    const delta: Record<string, number> = { ArrowLeft: 1, ArrowUp: 1, ArrowRight: -1, ArrowDown: -1, PageUp: 3, PageDown: -3 }
    if (!(e.key in delta)) return
    e.preventDefault()
    edit.onHardness(layers[index].id, hardnessAt(hardnessIndex(layers[index].hardness) + delta[e.key]))
  }

  function keyBand(e: KeyboardEvent, index: number) {
    if (!edit) return
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault()
      edit.onSelect(layers[index].id)
      return
    }
    const next = e.key === 'ArrowDown' ? layers[index + 1] : e.key === 'ArrowUp' ? layers[index - 1] : undefined
    if (!next) return
    e.preventDefault()
    edit.onSelect(next.id)
    bandRefs.current.get(next.id)?.focus()
  }

  const drawFrom = (e: { clientX: number; clientY: number }) => {
    const pt = local(e)
    return {
      bottom: Math.max(bottom + MIN_THICKNESS, Math.min(axisMax, depthAt(pt.y))),
      hardness: hardnessAtX(pt.x),
    }
  }

  // Axis readouts: where the edge being moved (or about to be placed) sits.
  let depthCursor: number | null = null
  let hardCursor: Hardness | null = null
  const active = drag ?? focus
  if (active && layers[active.index]) {
    if (active.kind === 'depth') depthCursor = layers[active.index].bottom
    else hardCursor = layers[active.index].hardness
  } else if (ghost) {
    depthCursor = ghost.bottom
    hardCursor = ghost.hardness
  }

  const selectedIndex = edit ? layers.findIndex((l) => l.id === edit.selectedId) : -1
  const selected = selectedIndex >= 0 ? layers[selectedIndex] : null
  const roomBelow = py1 - yOf(bottom)

  return (
    <div ref={wrapRef} className={`sp-plot${edit ? ' sp-plot-edit' : ''}${drag ? ' is-dragging' : ''} ${className ?? ''}`}>
      {width > 0 && (
        <svg
          ref={svgRef}
          width={width}
          height={height}
          role={edit ? 'group' : 'img'}
          aria-label={edit ? 'Snow profile. Layers from the snow surface down.' : `Snow profile. ${profileSummary(layers)}`}
        >
          <defs>
            <pattern id={`${uid}-hatch`} width="6" height="6" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
              <rect width="6" height="6" className="sp-hatch-ground" />
              <path d="M0 0v6" className="sp-hatch-line" />
            </pattern>
            <pattern id={`${uid}-hatch-on`} width="6" height="6" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
              <rect width="6" height="6" className="sp-hatch-ground-on" />
              <path d="M0 0v6" className="sp-hatch-line-on" />
            </pattern>
          </defs>

          {/* Column heads */}
          <text x={px0 - 6} y={14} textAnchor="end" className="sp-head">cm</text>
          <text x={px0} y={14} className="sp-head">Hand hardness</text>
          <text x={formX} y={14} className="sp-head">Form</text>
          <text x={sizeX} y={14} className="sp-head">mm</text>

          {/* Grid: depth ticks and the six hardness steps */}
          {ticks.map((d) => (
            <g key={d}>
              {d > 0 && d < axisMax && <path d={`M${px0} ${Math.round(yOf(d)) + 0.5}H${px1}`} className="sp-grid" />}
              <text
                x={px0 - 6}
                y={Math.min(py1, Math.max(py0 + 8, yOf(d) + 4))}
                textAnchor="end"
                className={`sp-tick${d === snowDepth ? ' sp-tick-ground' : ''}`}
              >
                {heightOf(d)}
              </text>
            </g>
          ))}
          {HARDNESS_STEPS.map((s) => {
            const x = Math.round(xOf(s.code as Hardness)) + 0.5
            return (
              <g key={s.code}>
                <path d={`M${x} ${py0}V${py1 + 4}`} className="sp-grid" />
                <text x={x} y={py1 + 16} textAnchor="middle" className="sp-axis">
                  {s.code}
                  <title>{s.name}</title>
                </text>
              </g>
            )
          })}

          {/* Layers */}
          {layers.map((l, i) => {
            const y0 = Math.round(yOf(l.top)) + 0.5
            const y1 = Math.round(yOf(l.bottom)) + 0.5
            const x0 = Math.round(xOf(l.hardness)) + 0.5
            const h = y1 - y0
            const on = edit?.selectedId === l.id
            // The hardness code sits in the bar when there is room, otherwise just
            // left of it. The selected layer's handles need the bar, so its code
            // steps outside sooner, and always shows.
            const roomy = px1 - x0 >= (on ? 64 : 40) && h >= (on ? 18 : 14)
            const inside = roomy || x0 - px0 < 34
            const pad = on ? 7 : 0
            const fill = l.concern ? `url(#${uid}-hatch${on ? '-on' : ''})` : undefined
            return (
              <g key={l.id} className={`sp-layer${on ? ' is-selected' : ''}${l.concern ? ' is-concern' : ''}`}>
                <path d={`M${px0} ${y1}H${x0}`} className="sp-guide" />
                <rect x={x0} y={y0} width={px1 - x0} height={h} className="sp-bar" style={fill ? { fill } : undefined} />
                {(on || h >= 14) && (
                  <text
                    x={inside ? x0 + 6 + pad : x0 - 5 - pad}
                    y={(y0 + y1) / 2 + 4}
                    textAnchor={inside ? 'start' : 'end'}
                    className={`sp-code ${inside ? 'sp-code-in' : 'sp-code-out'}`}
                  >
                    {l.hardness}
                  </text>
                )}
                {edit && (
                  <rect
                    ref={(el) => {
                      if (el) bandRefs.current.set(l.id, el)
                      else bandRefs.current.delete(l.id)
                    }}
                    x={1}
                    y={y0}
                    width={width - 2}
                    height={h}
                    className="sp-band"
                    role="button"
                    aria-pressed={on}
                    aria-label={layerLabel(i, l.top, l)}
                    tabIndex={on || (selectedIndex < 0 && i === 0) ? 0 : -1}
                    onClick={() => edit.onSelect(l.id)}
                    onKeyDown={(e) => keyBand(e, i)}
                  />
                )}
              </g>
            )
          })}

          {/* Frame: snow surface on top, the hardness axis at the right */}
          <rect x={px0 + 0.5} y={py0 + 0.5} width={plotW} height={plotH} className="sp-frame" />

          {/* The ground, where the snow depth puts it */}
          {snowDepth !== null && (
            <g className="sp-ground">
              <path d={`M${px0} ${Math.round(yOf(snowDepth))}H${px1 + 1}`} />
            </g>
          )}

          {/* Margin columns: grain form and size, with a leader back to the layer */}
          {labelled.map((l, i) => {
            const cy = (yOf(l.top) + yOf(l.bottom)) / 2
            const ly = labelYs[i]
            return (
              <g
                key={l.id}
                className={`sp-margin${edit?.selectedId === l.id ? ' is-selected' : ''}`}
                onClick={edit ? () => edit.onSelect(l.id) : undefined}
              >
                <path d={`M${px1 + 1} ${cy}h3L${formX - 5} ${ly}h3`} className="sp-leader" />
                {l.grain_form && (
                  <>
                    <g transform={`translate(${formX} ${ly - 6})`} className="sp-symbol">
                      <GrainSymbol code={l.grain_form} />
                    </g>
                    <text x={formX + 17} y={ly + 4} className="sp-code">
                      {l.grain_form}
                    </text>
                  </>
                )}
                {l.grain_size && (
                  <text x={sizeX} y={ly + 4} className="sp-code sp-code-size">
                    {l.grain_size}
                  </text>
                )}
              </g>
            )
          })}

          {edit && (
            <>
              {awaitingDepth && layers.length === 0 && (
                <>
                  <text x={px0 + plotW / 2} y={py0 + plotH / 2 - 4} textAnchor="middle" className="sp-hint">
                    Enter the snow depth
                  </text>
                  <text x={px0 + plotW / 2} y={py0 + plotH / 2 + 14} textAnchor="middle" className="sp-hint sp-hint-sub">
                    to start placing layers
                  </text>
                </>
              )}

              {/* Open ground under the last layer: click to place the next one */}
              {roomBelow >= 3 && !awaitingDepth && (
                <>
                  {roomBelow >= 36 && !ghost && !drag && (
                    <text x={px0 + plotW / 2} y={yOf(bottom) + roomBelow / 2 + 4} textAnchor="middle" className="sp-hint">
                      {layers.length === 0 ? 'Click to place the first layer' : 'Click to add the next layer'}
                    </text>
                  )}
                  {ghost && !drag && (
                    <rect
                      x={Math.round(xOf(ghost.hardness)) + 0.5}
                      y={Math.round(yOf(bottom)) + 0.5}
                      width={px1 - Math.round(xOf(ghost.hardness))}
                      height={Math.max(1, Math.round(yOf(ghost.bottom)) - Math.round(yOf(bottom)))}
                      className="sp-ghost"
                    />
                  )}
                  <rect
                    x={px0}
                    y={yOf(bottom)}
                    width={plotW}
                    height={roomBelow}
                    className="sp-draw"
                    onPointerMove={(e) => e.pointerType === 'mouse' && setGhost(drawFrom(e))}
                    onPointerLeave={() => setGhost(null)}
                    onClick={(e) => {
                      const at = drawFrom(e)
                      setGhost(null)
                      edit.onDraw(at.bottom, at.hardness, axisMax)
                    }}
                  />
                </>
              )}

              {/* Drag targets: every layer's left edge and lower line */}
              {layers.map((l, i) => {
                const y0 = yOf(l.top)
                const y1 = yOf(l.bottom)
                const inset = y1 - y0 >= 16 ? 5 : 0
                return (
                  <rect
                    key={`h-${l.id}`}
                    x={xOf(l.hardness) - 6}
                    y={y0 + inset}
                    width={12}
                    height={Math.max(2, y1 - y0 - inset * 2)}
                    className="sp-grab sp-grab-x"
                    {...dragProps('hardness', i)}
                  />
                )
              })}
              {layers.map((l, i) => (
                <rect
                  key={`d-${l.id}`}
                  x={px0}
                  y={yOf(l.bottom) - 5}
                  width={plotW}
                  height={10}
                  className="sp-grab sp-grab-y"
                  {...dragProps('depth', i)}
                />
              ))}

              {/* Handles on the selected layer, also keyboard sliders */}
              {selected && (
                <>
                  {selectedIndex > 0 && yOf(selected.bottom) - yOf(selected.top) >= 18 && (
                    <Handle
                      x={(xOf(selected.hardness) + px1) / 2}
                      y={yOf(selected.top)}
                      label={`Top of layer ${selectedIndex + 1}`}
                      orientation="vertical"
                      now={selected.top}
                      min={layers[selectedIndex - 1].top + MIN_THICKNESS}
                      max={selected.bottom - MIN_THICKNESS}
                      text={`${selected.top} centimetres`}
                      onKeyDown={(e) => keyDepth(e, selectedIndex - 1)}
                      onFocus={() => setFocus({ kind: 'depth', index: selectedIndex - 1 })}
                      onBlur={() => setFocus(null)}
                      drag={dragProps('depth', selectedIndex - 1)}
                    />
                  )}
                  <Handle
                    x={xOf(selected.hardness)}
                    y={(yOf(selected.top) + yOf(selected.bottom)) / 2}
                    label={`Hand hardness of layer ${selectedIndex + 1}`}
                    orientation="horizontal"
                    now={hardnessIndex(selected.hardness) + 1}
                    min={1}
                    max={HARDNESS.length}
                    text={`${selected.hardness}, ${hardnessName(selected.hardness)}`}
                    onKeyDown={(e) => keyHardness(e, selectedIndex)}
                    onFocus={() => setFocus({ kind: 'hardness', index: selectedIndex })}
                    onBlur={() => setFocus(null)}
                    drag={dragProps('hardness', selectedIndex)}
                  />
                  <Handle
                    x={(xOf(selected.hardness) + px1) / 2}
                    y={yOf(selected.bottom)}
                    label={`Bottom of layer ${selectedIndex + 1}`}
                    orientation="vertical"
                    now={selected.bottom}
                    min={selected.top + MIN_THICKNESS}
                    max={layers[selectedIndex + 1] ? layers[selectedIndex + 1].bottom - MIN_THICKNESS : MAX_DEPTH}
                    text={`${selected.bottom} centimetres`}
                    onKeyDown={(e) => keyDepth(e, selectedIndex)}
                    onFocus={() => setFocus({ kind: 'depth', index: selectedIndex })}
                    onBlur={() => setFocus(null)}
                    drag={dragProps('depth', selectedIndex)}
                  />
                </>
              )}

              {/* Axis readouts while an edge is moving */}
              {depthCursor !== null && (
                <g className="sp-cursor" transform={`translate(0 ${Math.min(py1 - 9, Math.max(py0 - 9, yOf(depthCursor) - 9))})`}>
                  <rect width={COL_DEPTH - 5} height={18} rx={2} />
                  <text x={(COL_DEPTH - 5) / 2} y={13} textAnchor="middle">
                    {heightOf(depthCursor)}
                  </text>
                </g>
              )}
              {hardCursor !== null && (
                <g className="sp-cursor" transform={`translate(${Math.max(px0, Math.min(px1 - 30, xOf(hardCursor) - 15))} ${py1 + 6})`}>
                  <rect width={30} height={18} rx={2} />
                  <text x={15} y={13} textAnchor="middle">
                    {hardCursor}
                  </text>
                </g>
              )}
            </>
          )}
        </svg>
      )}
    </div>
  )
}

function Handle({
  x,
  y,
  label,
  orientation,
  now,
  min,
  max,
  text,
  onKeyDown,
  onFocus,
  onBlur,
  drag,
}: {
  x: number
  y: number
  label: string
  orientation: 'horizontal' | 'vertical'
  now: number
  min: number
  max: number
  text: string
  onKeyDown: (e: KeyboardEvent) => void
  onFocus: () => void
  onBlur: () => void
  drag: Record<string, (e: PointerEvent<SVGElement>) => void>
}) {
  return (
    <rect
      x={Math.round(x) - 4}
      y={Math.round(y) - 4}
      width={9}
      height={9}
      className={`sp-handle sp-handle-${orientation === 'vertical' ? 'y' : 'x'}`}
      role="slider"
      tabIndex={0}
      aria-label={label}
      aria-orientation={orientation}
      aria-valuenow={now}
      aria-valuemin={min}
      aria-valuemax={max}
      aria-valuetext={text}
      onKeyDown={onKeyDown}
      onFocus={onFocus}
      onBlur={onBlur}
      {...drag}
    />
  )
}
