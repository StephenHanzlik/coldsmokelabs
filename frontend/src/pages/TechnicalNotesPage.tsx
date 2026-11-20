import { useEffect, useState, type MouseEvent, type ReactNode } from 'react'
import { formatRoute } from '../api/route'
import { runPer100 } from '../api/energyLine'
import EnergyLineFigure from '../components/EnergyLineFigure'
import Icon from '../components/Icon'

// The technical notes (#/technical-notes): how the app's models work, for
// the accounts that get the avalanche path check (features.runout).
//
// A note reads like a post on the app's own sheet: a large masthead, prose
// on the stone ground at a reading size, and its figure, table, pipeline,
// settings, and lab bench in white hairline cards. The app's instrument
// details keep it technical: mono section numbers and codes, lists as coded
// rows under a graphite rule (as the field record's are), and a sticky white
// sheet card with the contents (following the scroll), reading progress,
// and the model's facts.
// TN-01 is the reader-facing side of docs/avalanche-path-model.md.

interface Note {
  id: string
  code: string
  title: string
  topic: string
  summary: string
  minutes: number
}

const NOTES: Note[] = [
  {
    id: 'tn-01',
    code: 'TN-01',
    title: 'How far can it run?',
    topic: 'Avalanche paths',
    summary:
      'How the avalanche path check finds the slopes above your route, how far their avalanches could run, and where the model stops.',
    minutes: 6,
  },
]

export default function TechnicalNotesPage({ note }: { note?: string }) {
  const found = note ? NOTES.find((n) => n.id === note) : undefined
  if (found) return <AvalanchePaths note={found} />
  return (
    <div className="page tn-index">
      <h1 className="page-title">Technical notes</h1>
      <p className="tn-index-lede">How the models behind ColdSmoke Labs work, what they borrow, and where they stop.</p>
      {note && <p className="callout">There’s no technical note called “{note}”. Here are the ones there are.</p>}
      <ol className="tn-list">
        {NOTES.map((n) => (
          <li key={n.id}>
            <a href={formatRoute({ view: 'technical-notes', note: n.id })} className="tn-list-row">
              <span className="tn-code">{n.code}</span>
              <span className="tn-list-main">
                <strong>{n.title}</strong>
                <span>{n.summary}</span>
              </span>
              <span className="tn-list-meta">
                {n.topic} · {n.minutes} min read
              </span>
              <Icon name="arrow-right" size={16} />
            </a>
          </li>
        ))}
      </ol>
    </div>
  )
}

// --- The sheet: header, sections, and the sheet card -------------------------

interface Part {
  id: string
  no: string
  title: string
}

// The section in view: the last one whose top has passed a line 40% of the
// way down the window, or the last section at the foot of the page.
function useCurrent(ids: string[]) {
  const [current, setCurrent] = useState(0)
  useEffect(() => {
    const read = () => {
      const line = window.innerHeight * 0.4
      let at = 0
      ids.forEach((id, i) => {
        const el = document.getElementById(id)
        if (el && el.getBoundingClientRect().top <= line) at = i
      })
      if (window.innerHeight + window.scrollY >= document.documentElement.scrollHeight - 4) at = ids.length - 1
      setCurrent(at)
    }
    read()
    window.addEventListener('scroll', read, { passive: true })
    window.addEventListener('resize', read)
    return () => {
      window.removeEventListener('scroll', read)
      window.removeEventListener('resize', read)
    }
  }, [ids])
  return current
}

// The app's routes are hashes too, so a section link scrolls by hand
// rather than changing the address.
function jump(e: MouseEvent, id: string) {
  e.preventDefault()
  const smooth = !window.matchMedia('(prefers-reduced-motion: reduce)').matches
  document.getElementById(id)?.scrollIntoView({ behavior: smooth ? 'smooth' : 'auto' })
}

function Sheet({
  note,
  parts,
  facts,
  lede,
  children,
}: {
  note: Note
  parts: Part[]
  facts: [string, ReactNode][]
  lede: string
  children: ReactNode
}) {
  const [ids] = useState(() => parts.map((p) => p.id))
  const current = useCurrent(ids)
  return (
    <div className="page tn">
      <a className="tn-back" href={formatRoute({ view: 'technical-notes' })}>
        <Icon name="arrow-left" size={14} /> Technical notes
      </a>
      <div className="tn-layout">
        <header className="tn-head">
          <h1 className="tn-title">{note.title}</h1>
          <p className="tn-meta">
            <span className="tn-code">{note.code}</span>
            <span>{note.topic}</span>
            <span>{note.minutes} min read</span>
            <span className="badge">Labs draft</span>
          </p>
          <p className="tn-lede">{lede}</p>
        </header>

        <div className="tn-work">{children}</div>

        <aside className="tn-sheet" aria-label="This note">
          <span className="tn-sheet-hole" aria-hidden="true" />
          <p className="tn-sheet-title">{note.topic}</p>
          <p className="tn-sheet-meta">
            Sheet <span className="tn-code">{note.code}</span> · {note.minutes} min read
          </p>
          <div className="tn-sheet-bar" aria-hidden="true">
            {parts.map((p, i) => (
              <span key={p.id} className={i < current ? 'is-done' : i === current ? 'is-current' : undefined} />
            ))}
          </div>
          <nav aria-label="Sections" className="tn-toc">
            <ol>
              {parts.map((p, i) => (
                <li key={p.id}>
                  <a href={`#${p.id}`} aria-current={i === current ? 'location' : undefined} onClick={(e) => jump(e, p.id)}>
                    <span className="tn-code">{p.no}</span>
                    {p.title}
                  </a>
                </li>
              ))}
            </ol>
          </nav>
          <dl className="tn-sheet-facts">
            {facts.map(([k, v]) => (
              <div key={k}>
                <dt>{k}</dt>
                <dd>{v}</dd>
              </div>
            ))}
          </dl>
          <p className="tn-sheet-note">A model of the ground, not of today’s snow.</p>
        </aside>
      </div>
    </div>
  )
}

function Part({ part, point, children }: { part: Part; point: ReactNode; children: ReactNode }) {
  return (
    <section className="tn-part" id={part.id} aria-labelledby={`${part.id}-h`}>
      <h2 className="tn-part-head" id={`${part.id}-h`}>
        <span className="tn-code">{part.no}</span>
        {part.title}
      </h2>
      <p className="tn-point">{point}</p>
      {children}
    </section>
  )
}

const Body = ({ children }: { children: ReactNode }) => <div className="tn-body">{children}</div>

// Coded rows under a graphite rule, as the field record's entries are.
function Rows({ label, rows }: { label: string; rows: { code: string; head: ReactNode; text?: ReactNode; aside?: string }[] }) {
  return (
    <div className="tn-rows">
      <p className="tn-label">{label}</p>
      <ol>
        {rows.map((r) => (
          <li key={r.code}>
            <span className="tn-code">{r.code}</span>
            <span className="tn-row-main">
              <strong>{r.head}</strong>
              {r.text && <span>{r.text}</span>}
            </span>
          </li>
        ))}
      </ol>
    </div>
  )
}

// --- TN-01 ---------------------------------------------------------------------

const PARTS: Part[] = [
  { id: 'tn-alpha', no: '01', title: 'The alpha angle' },
  { id: 'tn-flowpy', no: '02', title: 'Flow-Py' },
  { id: 'tn-ours', no: '03', title: 'Our layer on top' },
  { id: 'tn-limits', no: '04', title: 'Where the model stops' },
  { id: 'tn-bench', no: '05', title: 'On the lab bench' },
  { id: 'tn-refs', no: '06', title: 'Further reading' },
]

// By the problem's size; a persistent or deep persistent slab counts one
// size larger (backend internal/runout, DefaultModel and SizeClass).
const ALPHAS = [
  { alpha: 20, use: 'Size 4 and 5, and size 3 persistent slabs', ours: true },
  { alpha: 23, use: 'Size 3, and size 2 persistent slabs', ours: true },
  { alpha: 25, use: 'A common default in hazard mapping', ours: false },
  { alpha: 27, use: 'Size 2, and size 1 persistent slabs', ours: true },
  { alpha: 30, use: 'Size 1: small, short-running slides', ours: true },
]

const STEPS = [
  {
    ours: true,
    title: 'Your problems, mapped',
    text: 'We turn the avalanche problems in your plan, their aspects and their size, into start zones and alpha angles.',
  },
  {
    ours: true,
    title: 'Only what can reach you',
    text: 'Before anything runs, we drop every start zone whose avalanche can’t reach your route over the ground between. That keeps about one in twenty.',
  },
  { ours: false, title: 'The paths', text: 'Flow-Py runs each avalanche from those start zones down across the 10 m terrain.' },
  {
    ours: true,
    title: 'Judged against your plan',
    text: 'We keep only the paths that reach your track, counted as 10 m either side of the route, and only the parts of them headed for it. Then we flag every crossing and every steep pitch against the terrain you said you’d take on.',
  },
]

const SETTINGS = [
  { k: 'Start zones', v: '30° to 60°', note: 'Facing your problems’ aspects; from 35° for loose snow' },
  { k: 'Alpha', v: '30° to 20°', note: 'By the problem’s size; persistent slabs count one size larger' },
  { k: 'Terrain', v: '10 m grid', note: 'USGS 3DEP, every US state' },
  { k: 'Search margin', v: '1.5 km', note: 'Around the route, for start zones far above it' },
  { k: 'Track', v: 'Route ± 10 m', note: 'A path that comes this close crosses the route' },
  { k: 'Spreading', v: 'Exponent 8', note: 'Flow-Py’s avalanche setting; 12 for wet snow, which keeps to gullies' },
  { k: 'Speed cap', v: '14 to 73 m/s', note: 'By the problem’s size: 10 m of energy height for size 1, up to 270 m for size 4 and 5' },
]

function AvalanchePaths({ note }: { note: Note }) {
  return (
    <Sheet
      note={note}
      parts={PARTS}
      lede="Every avalanche course teaches you to look up: at the slopes above you, not just the one under your skis. Our avalanche path check does that looking for your whole planned route. Here is how it works, what it borrows from nearly a century of avalanche science, and where it stops."
      facts={[
        ['Model', 'Flow-Py + our route layer'],
        ['Terrain', '10 m USGS 3DEP'],
        ['Alpha', '30° to 20°, by size'],
        ['Version', <span className="tn-code">v4 · 27AD81D</span>],
      ]}
    >
      <Part part={PARTS[0]} point="How far an avalanche runs comes down to one angle: from where it stopped, back up to where it started.">
        <Body>
          <p>
            Stand where an avalanche stopped and look back up at where it started. The angle between that sightline and the horizon is the
            alpha angle. Big, fast avalanches have small alpha angles: they run a long way for the height they fall. Small ones stop early.
          </p>
          <p>
            Swiss geologist Albert Heim noticed this for rockfalls in the 1930s. Norwegian researchers turned it into a working tool around
            1980, by measuring hundreds of real avalanche paths and finding that most stop at an alpha angle in the 20s. Today it sits under
            almost every serious runout model, including ours.
          </p>
          <p>
            Think of it as an energy line: a straight line drawn down from the top of the start zone at the alpha angle. Where the line is
            above the ground, the avalanche still has energy to keep going. Where it meets the ground, it runs out. Drag the slider to see
            why one degree matters.
          </p>
        </Body>
        <EnergyLineFigure />
        <Body>
          <div className="tn-formula">
            <p className="tn-label">Rule of thumb</p>
            <p>
              Run-out ≈ <span className="tn-math">fall height ÷ tan α</span>, in a straight line from where it started.
            </p>
          </div>
          <div className="tn-box tn-table-wrap">
            <table className="tn-table">
              <thead>
                <tr>
                  <th scope="col">α</th>
                  <th scope="col">Per 100 m of fall</th>
                  <th scope="col">Where we use it</th>
                </tr>
              </thead>
              <tbody>
                {ALPHAS.map((a) => (
                  <tr key={a.alpha} className={a.ours ? undefined : 'is-other'}>
                    <td className="tn-num">{a.alpha}°</td>
                    <td className="tn-num">{runPer100(a.alpha)} m</td>
                    <td>
                      {a.use}
                      {a.ours && <span className="badge badge-ink">Ours</span>}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Body>
      </Part>

      <Part part={PARTS[1]} point="An alpha angle tells you how far. Flow-Py, an open, peer-reviewed model, tells you where.">
        <Body>
          <p>
            Avalanches follow gullies, spill over benches, and fan out across open slopes. For that we use Flow-Py, an open-source model
            built by avalanche scientists at Austria’s Federal Research and Training Centre for Forests, Natural Hazards and Landscape
            (BFW). It sends each avalanche downhill cell by cell across a 10 m map of the ground, steered by three simple ideas.
          </p>
          <dl className="tn-trio">
            <div>
              <dt>Energy line</dt>
              <dd>Decides how far it can go.</dd>
            </div>
            <div>
              <dt>Steepness</dt>
              <dd>Pulls it toward the fall line.</dd>
            </div>
            <div>
              <dt>Persistence</dt>
              <dd>Keeps it moving the way it was going, so it doesn’t take hairpin turns a real avalanche couldn’t.</dd>
            </div>
          </dl>
          <p>
            It’s fast enough to run across whole mountain ranges, which is why researchers and hazard mappers use it to screen terrain
            before more detailed work. And because it’s open, anyone can check exactly what it does.
          </p>
          <Rows
            label="Credentials"
            rows={[
              {
                code: 'PUB',
                head: 'Peer reviewed',
                text: (
                  <>
                    In <i>Geoscientific Model Development</i> (D’Amboise et al., 2022)
                  </>
                ),
              },
              { code: 'ORG', head: 'Built by BFW', text: 'Austria’s federal natural hazards research centre' },
              {
                code: 'LIN',
                head: 'Lineage',
                text: 'The energy-line and alpha-angle tradition, from Heim to the Norwegian alpha–beta model',
              },
              {
                code: 'NOW',
                head: 'Part of AvaFrame',
                text: 'An open avalanche modeling framework from Austrian research and avalanche-control partners',
              },
              {
                code: 'LIC',
                head: 'Open source, GPL-3.0',
                text: 'We run its published code in its own service, with one faster sort that gives the same order.',
              },
            ]}
          />
        </Body>
      </Part>

      <Part
        part={PARTS[2]}
        point="Flow-Py answers “where could avalanches go?” Our route layer answers “which of them reach my route, and does that fit my plan?”"
      >
        <ol className="tn-box tn-pipe">
          {STEPS.map((s, i) => (
            <li key={s.title}>
              <span className="tn-pipe-top">
                <span className="tn-code">STEP {String(i + 1).padStart(2, '0')}</span>
                <span className={`badge${s.ours ? ' badge-ink' : ''}`}>{s.ours ? 'Ours' : 'Flow-Py'}</span>
              </span>
              <strong>{s.title}</strong>
              <span>{s.text}</span>
            </li>
          ))}
        </ol>
        <div className="tn-box tn-spec">
          <div className="tn-spec-head">
            <p className="tn-label">Settings we run with</p>
            <span className="tn-code">MODEL v1 · FLOW-PY 27AD81D</span>
          </div>
          <dl>
            {SETTINGS.map((s) => (
              <div key={s.k}>
                <dt>{s.k}</dt>
                <dd>{s.v}</dd>
                <dd className="tn-spec-note">{s.note}</dd>
              </div>
            ))}
          </dl>
        </div>
      </Part>

      <Part
        part={PARTS[3]}
        point="A model is a second pair of eyes on the map, not a verdict. It knows the shape of the ground. It doesn’t know today’s snow."
      >
        <Body>
          <Rows
            label="What it can miss"
            rows={[
              {
                code: 'MISS-01',
                head: 'Slopes too small for a 10 m grid',
                text: 'A roll-over, a gully wall, a creek bank. Small slopes still bury people.',
              },
              { code: 'MISS-02', head: 'Cornices, and loading from today’s wind' },
              { code: 'MISS-03', head: 'Forest', text: 'Trees can slow or stop a slide. The model treats every slope as open.' },
              { code: 'MISS-04', head: 'Elevation bands', text: 'For now, a problem counts on its aspects at every elevation.' },
              {
                code: 'MISS-05',
                head: 'The day itself',
                text: 'Anything the forecast, the snowpack, or your own eyes tell you on the day.',
              },
            ]}
          />
        </Body>
      </Part>

      <Part
        part={PARTS[4]}
        point="Terrain is the part of the avalanche problem that never changes. Snow and wind change every day. These come next; they aren’t in the app yet."
      >
        <div className="tn-box tn-bench">
          <article>
            <span className="tn-pipe-top">
              <span className="tn-code">LAB-02 · SNOWPACK</span>
              <span className="badge">In development</span>
            </span>
            <strong>A snowpack you can see into</strong>
            <svg viewBox="0 0 320 90" role="img" aria-label="Layers of a snowpack with one weak layer marked.">
              <rect x="0" y="0" width="320" height="18" fill="var(--well)" stroke="var(--line)" />
              <rect x="0" y="18" width="320" height="26" fill="var(--surface)" stroke="var(--line)" />
              <rect x="0" y="44" width="320" height="8" fill="var(--problem-4)" />
              <rect x="0" y="52" width="320" height="38" fill="var(--well)" stroke="var(--line)" />
              <text x="8" y="13" className="tn-svg-note">
                new snow
              </text>
              <text x="8" y="35" className="tn-svg-note">
                wind slab
              </text>
              <text x="210" y="50.5" className="tn-svg-label tn-svg-small">
                buried weak layer
              </text>
              <text x="8" y="75" className="tn-svg-note">
                old snow
              </text>
            </svg>
            <span>
              Layered snowpack models build the season’s snow day by day from weather: when a weak layer formed, how deep it’s buried, and
              whether it’s getting stronger. The goal is to show how the snowpack under your route probably got this way.
            </span>
          </article>
          <article>
            <span className="tn-pipe-top">
              <span className="tn-code">LAB-03 · WIND</span>
              <span className="badge">In development</span>
            </span>
            <strong>Where the wind put the snow</strong>
            <svg viewBox="0 0 320 90" role="img" aria-label="Wind carrying snow over a ridge and loading the lee slope.">
              <path d="M0 80 L120 30 L150 26 L300 84 L320 84 L320 90 L0 90 Z" fill="var(--well)" stroke="var(--ink)" strokeWidth="1.5" />
              <path d="M150 26 L172 22 L230 52 L196 50 Z" fill="var(--problem-4)" />
              <g stroke="var(--ink-3)" strokeWidth="1.4" fill="none" strokeLinecap="round">
                <path d="M10 22 C40 18 70 18 100 14" />
                <path d="M96 10 l6 4 -7 3" />
                <path d="M20 44 C50 38 80 30 112 26" />
                <path d="M107 22 l6 4 -7 3" />
              </g>
              <text x="236" y="46" className="tn-svg-label tn-svg-small">
                loaded lee slope
              </text>
              <text x="10" y="58" className="tn-svg-note">
                wind
              </text>
            </svg>
            <span>
              Wind moves more snow than any storm drops on a lee slope. A wind transport model reads the forecast winds against the terrain
              to estimate which slopes are being loaded, so “wind slab on NE” can become a map.
            </span>
          </article>
        </div>
      </Part>

      <Part part={PARTS[5]} point="The model’s sources, from the first idea to the code we run.">
        <Body>
          <Rows
            label="Sources"
            rows={[
              {
                code: 'REF-1',
                head: 'D’Amboise et al. (2022)',
                text: (
                  <>
                    Flow-Py v1.0: a customizable, open-source simulation tool to estimate runout and intensity of gravitational mass flows.{' '}
                    <i>Geoscientific Model Development</i>, 15.
                  </>
                ),
              },
              {
                code: 'REF-2',
                head: 'Lied and Bakkehøi (1980)',
                text: (
                  <>
                    Empirical calculations of snow-avalanche run-out distance based on topographic parameters. <i>Journal of Glaciology</i>,
                    26(94).
                  </>
                ),
              },
              {
                code: 'REF-3',
                head: 'Heim (1932)',
                text: (
                  <>
                    <i>Bergsturz und Menschenleben</i>. Zürich: Fretz &amp; Wasmuth.
                  </>
                ),
              },
              {
                code: 'REF-4',
                head: 'AvaFrame',
                text: (
                  <>
                    The open avalanche framework:{' '}
                    <a href="https://avaframe.org" target="_blank" rel="noreferrer" className="source-link">
                      avaframe.org
                      <Icon name="external" size={11} />
                    </a>
                  </>
                ),
              },
              { code: 'REF-5', head: 'U.S. Geological Survey', text: '3D Elevation Program, 1/3 arc-second DEM (public domain).' },
            ]}
          />
          <p className="tn-fine">Flow-Py © its authors, GPL-3.0. ColdSmoke Labs isn’t affiliated with BFW or AvaFrame.</p>
        </Body>
      </Part>
    </Sheet>
  )
}
