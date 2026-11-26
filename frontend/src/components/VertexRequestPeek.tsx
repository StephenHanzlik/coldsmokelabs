import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { shortenPositions } from '../api/vertex'
import type { VertexRunRequest } from '../api/types'

// Vertex's request, as JSON: everything the page has put together, exactly
// as Run the model sends it to POST /api/vertex/run. A small button in the
// run bar opens it in a panel over the bar; Escape, the button again, or a
// click outside closes it. The route's long lists of positions are
// shortened to their ends (shortenPositions) unless "Full route" is on,
// each position sits on one line, and the route comes last, so the problems,
// filters, and settings read first. Copy always copies the whole request.

// A position's numbers, pretty-printed one per line, back on one line.
const POSITION = /\[\s+(-?[\d.e+-]+),\s+(-?[\d.e+-]+)(?:,\s+(-?[\d.e+-]+))?\s+\]/g
const pretty = (v: unknown) =>
  JSON.stringify(v, null, 2).replace(POSITION, (_, a, b, c) => `[${a}, ${b}${c === undefined ? '' : `, ${c}`}]`)

const KEY = /^(\s*)"([^"]+)":/
const TOKEN = /("(?:[^"\\]|\\.)*")|(-?\d+(?:\.\d+)?(?:e[+-]?\d+)?)|\b(true|false|null)\b/g

// One line of pretty-printed JSON, its key and values in their own spans.
function line(text: string, i: number): ReactNode {
  const parts: ReactNode[] = []
  let rest = text
  const key = KEY.exec(rest)
  if (key) {
    parts.push(key[1], <span key="k" className="vxj-key">"{key[2]}"</span>, ':')
    rest = rest.slice(key[0].length)
  }
  let at = 0
  for (const m of rest.matchAll(TOKEN)) {
    parts.push(rest.slice(at, m.index))
    const cls = m[1] ? (m[1].startsWith('"…') ? 'vxj-more' : 'vxj-str') : m[2] ? 'vxj-num' : 'vxj-lit'
    parts.push(
      <span key={m.index} className={cls}>
        {m[0]}
      </span>,
    )
    at = (m.index ?? 0) + m[0].length
  }
  parts.push(rest.slice(at))
  return (
    <span key={i} className="vxj-line">
      {parts}
      {'\n'}
    </span>
  )
}

export default function VertexRequestPeek({ body }: { body: VertexRunRequest }) {
  const [open, setOpen] = useState(false)
  const [full, setFull] = useState(false)
  const [copied, setCopied] = useState(false)
  const root = useRef<HTMLDivElement>(null)

  const whole = useMemo(() => JSON.stringify(body, null, 2), [body])
  const shown = useMemo(() => {
    const { route, ...rest } = body
    const ordered = { ...rest, route }
    return pretty(full ? ordered : shortenPositions(ordered))
  }, [body, full])
  const kb = (new Blob([JSON.stringify(body)]).size / 1024).toFixed(1)

  useEffect(() => {
    if (!open) return
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false)
    const onDown = (e: PointerEvent) => root.current && !root.current.contains(e.target as Node) && setOpen(false)
    window.addEventListener('keydown', onKey)
    window.addEventListener('pointerdown', onDown)
    return () => {
      window.removeEventListener('keydown', onKey)
      window.removeEventListener('pointerdown', onDown)
    }
  }, [open])

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(whole)
      setCopied(true)
      window.setTimeout(() => setCopied(false), 1500)
    } catch {
      // No clipboard (an insecure page, say): the text can still be selected.
    }
  }

  return (
    <div className="vxj" ref={root}>
      <button
        type="button"
        className={`vxj-toggle${open ? ' is-open' : ''}`}
        aria-expanded={open}
        aria-controls="vxj-panel"
        onClick={() => setOpen((o) => !o)}
        title="The request this run sends"
      >
        <span aria-hidden="true">{'{ }'}</span> Request
      </button>
      {open && (
        <div id="vxj-panel" className="vxj-panel" role="dialog" aria-label="The request this run sends">
          <header className="vxj-head">
            <span className="vxj-title">
              <strong>POST</strong> /api/vertex/run <span className="vxj-size">{kb} KB</span>
            </span>
            <label className="vxj-full">
              <input type="checkbox" checked={full} onChange={(e) => setFull(e.target.checked)} /> Full route
            </label>
            <button type="button" className="vxj-copy" onClick={() => void copy()}>
              {copied ? 'Copied' : 'Copy'}
            </button>
          </header>
          <pre className="vxj-code" tabIndex={0}>
            <code>{shown.split('\n').map(line)}</code>
          </pre>
        </div>
      )}
    </div>
  )
}
