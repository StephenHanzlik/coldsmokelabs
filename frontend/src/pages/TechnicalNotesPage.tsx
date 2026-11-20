import type { ReactNode } from 'react'
import { formatRoute } from '../api/route'
import { runPer100 } from '../api/energyLine'
import EnergyLineFigure from '../components/EnergyLineFigure'
import Icon from '../components/Icon'

// The technical notes (#/technical-notes): how the app's models work, for
// the accounts that get the avalanche path check (features.runout). Each
// note is a long read in the app's own sheet style: prose on the stone
// ground, its figures, tables, and settings in white hairline cards. TN-01
// started as docs/technical-notes/tn-01-avalanche-paths.html; keep the two
// saying the same thing.

interface Note {
  id: string
  code: string
  title: string
  topic: string
  summary: string
  minutes: number
  lede: string
  facts: [string, string][]
  body: () => ReactNode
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
    lede: 'Every avalanche course teaches you to look up: at the slopes above you, not just the one under your skis. Our avalanche path check does that looking for your whole planned route. Here is how it works, what it borrows from nearly a century of avalanche science, and where it stops.',
    facts: [
      ['Model', 'Flow-Py, with our own route layer'],
      ['Terrain', '10 m USGS 3DEP'],
    ],
    body: () => <AvalanchePaths />,
  },
]

export const noteHref = (id: string) => formatRoute({ view: 'technical-notes', note: id })

export default function TechnicalNotesPage({ note }: { note?: string }) {
  const found = note ? NOTES.find((n) => n.id === note) : undefined
  if (found) return <NotePage note={found} />
  return (
    <div className="page tn-index">
      <h1 className="page-title">Technical notes</h1>
      <p className="tn-index-lede">How the models behind ColdSmoke Labs work, what they borrow, and where they stop.</p>
      {note && <p className="callout">There’s no technical note called “{note}”. Here are the ones there are.</p>}
      <ol className="tn-list">
        {NOTES.map((n) => (
          <li key={n.id}>
            <a href={noteHref(n.id)} className="tn-list-row">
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

function NotePage({ note }: { note: Note }) {
  return (
    <article className="page tn">
      <a className="tn-back" href={formatRoute({ view: 'technical-notes' })}>
        <Icon name="arrow-left" size={14} /> Technical notes
      </a>
      <header className="tn-head">
        <h1 className="page-title">{note.title}</h1>
        <p className="tn-meta">
          <span className="tn-code">{note.code}</span>
          <span>{note.topic}</span>
          <span className="badge">Labs draft</span>
        </p>
        <p className="tn-lede">{note.lede}</p>
        <dl className="tn-facts">
          {[...note.facts, ['Reading time', `About ${note.minutes} minutes`]].map(([k, v]) => (
            <div key={k}>
              <dt>{k}</dt>
              <dd>{v}</dd>
            </div>
          ))}
        </dl>
      </header>
      {note.body()}
    </article>
  )
}

function Section({ n, id, title, children }: { n: string; id: string; title: string; children: ReactNode }) {
  return (
    <section className="tn-section" aria-labelledby={id}>
      <h2 id={id}>
        <span className="tn-code">{n}</span>
        {title}
      </h2>
      {children}
    </section>
  )
}

const Term = ({ children }: { children: ReactNode }) => <strong className="tn-term">{children}</strong>

const ALPHAS = [
  { alpha: 20, use: 'Persistent and deep persistent slabs, and anything size 3 or larger', ours: true },
  { alpha: 23, use: 'Wind slabs, storm slabs, and the rest; also our check of all steep terrain', ours: true },
  { alpha: 25, use: 'A common default in hazard mapping', ours: false },
  { alpha: 30, use: 'Small, short-running slides', ours: false },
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
    text: 'Before anything runs, we drop every start zone whose energy line can’t touch your route. That keeps about one in twenty.',
  },
  { ours: false, title: 'The paths', text: 'Flow-Py runs each avalanche from those start zones down across the 10 m terrain.' },
  {
    ours: true,
    title: 'Judged against your plan',
    text: 'We find every crossing and every steep pitch, then flag them against the terrain you said you’d take on.',
  },
]

const SETTINGS = [
  { k: 'Start zones', v: '30° to 60°', note: 'Facing your problems’ aspects, or every aspect for the terrain check' },
  { k: 'Alpha', v: '20° or 23°', note: 'Lower for persistent slabs and big avalanches' },
  { k: 'Terrain', v: '10 m grid', note: 'USGS 3DEP, every US state' },
  { k: 'Search margin', v: '1.5 km', note: 'Around the route, for start zones far above it' },
  { k: 'Spreading', v: 'Exponent 8', note: 'Flow-Py’s avalanche setting; higher keeps paths narrower' },
  { k: 'Speed cap', v: 'About 73 m/s', note: '270 m of energy height; seldom reached' },
]

function AvalanchePaths() {
  return (
    <>
      <Section n="01" id="tn-alpha" title="The alpha angle">
        <div className="tn-prose">
          <p>
            Stand where an avalanche stopped and look back up at where it started. The angle between that sightline and the horizon is the{' '}
            <Term>alpha angle</Term>. Big, fast avalanches have small alpha angles: they run a long way for the height they fall. Small ones
            stop early.
          </p>
          <p>
            Swiss geologist Albert Heim noticed this for rockfalls in the 1930s. Norwegian researchers turned it into a working tool around
            1980, by measuring hundreds of real avalanche paths and finding that most stop at an alpha angle in the 20s. Today it sits under
            almost every serious runout model, including ours.
          </p>
          <p>
            Think of it as an <Term>energy line</Term>: a straight line drawn down from the top of the start zone at the alpha angle. Where
            the line is above the ground, the avalanche still has energy to keep going. Where it meets the ground, it runs out. Drag the
            slider to see why one degree matters.
          </p>
        </div>

        <EnergyLineFigure />

        <div className="tn-prose">
          <h3>The rule of thumb</h3>
          <p>
            An avalanche can run about <Term>its fall height ÷ tan(alpha)</Term> in a straight line from where it started.
          </p>
        </div>
        <div className="tn-card tn-table-wrap">
          <table className="tn-table">
            <thead>
              <tr>
                <th scope="col">Alpha</th>
                <th scope="col">Run-out for every 100 m of fall</th>
                <th scope="col">Where we use it</th>
              </tr>
            </thead>
            <tbody>
              {ALPHAS.map((a) => (
                <tr key={a.alpha} className={a.ours ? undefined : 'is-other'}>
                  <td className="tn-num">{a.alpha}°</td>
                  <td className="tn-num">{runPer100(a.alpha)} m</td>
                  <td>
                    {a.ours && <span className="badge badge-ink">Ours</span>}
                    {a.use}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Section>

      <Section n="02" id="tn-flowpy" title="Flow-Py">
        <div className="tn-two">
          <div className="tn-prose">
            <p>
              An alpha angle tells you <em>how far</em>. It doesn’t tell you <em>where</em>: avalanches follow gullies, spill over benches,
              and fan out across open slopes. For that we use <Term>Flow-Py</Term>, an open-source model built by avalanche scientists at
              Austria’s Federal Research and Training Centre for Forests, Natural Hazards and Landscape (BFW).
            </p>
            <p>
              Flow-Py sends each avalanche downhill cell by cell across a 10 m map of the ground. Three simple ideas steer it. The{' '}
              <Term>energy line</Term> decides how far it can go. <Term>Steepness</Term> pulls it toward the fall line.{' '}
              <Term>Persistence</Term> keeps it moving the way it was already going, so it doesn’t take hairpin turns a real avalanche
              couldn’t.
            </p>
            <p>
              It’s fast enough to run across whole mountain ranges, which is why researchers and hazard mappers use it to screen terrain
              before more detailed work. And because it’s open, anyone can check exactly what it does.
            </p>
          </div>
          <aside className="tn-card tn-cred" aria-labelledby="tn-cred">
            <h3 id="tn-cred" className="tn-card-head">
              Credentials
            </h3>
            <dl>
              <div>
                <dt>Published</dt>
                <dd>
                  Peer reviewed in <i>Geoscientific Model Development</i> (D’Amboise et al., 2022)
                </dd>
              </div>
              <div>
                <dt>Built by</dt>
                <dd>BFW, Austria’s federal natural hazards research centre</dd>
              </div>
              <div>
                <dt>Lineage</dt>
                <dd>The energy-line and alpha-angle tradition, from Heim to the Norwegian alpha–beta model</dd>
              </div>
              <div>
                <dt>Today</dt>
                <dd>Part of AvaFrame, an open avalanche modeling framework from Austrian research and avalanche-control partners</dd>
              </div>
              <div>
                <dt>License</dt>
                <dd>
                  Open source (GPL-3.0). We run its published code in its own service, with one faster sort that gives the same order.
                </dd>
              </div>
            </dl>
          </aside>
        </div>
      </Section>

      <Section n="03" id="tn-ours" title="Our layer on top">
        <div className="tn-prose">
          <p>
            Flow-Py answers “where could avalanches go?” for a patch of mountains. You want to know something narrower: “which of them reach{' '}
            <em>my</em> route, and does that fit the plan I made?” That part is ours: our own route layer, which wraps Flow-Py at both ends.
          </p>
        </div>
        <ol className="tn-card tn-steps">
          {STEPS.map((s, i) => (
            <li key={s.title}>
              <span className="tn-step-top">
                <span className="tn-code">{String(i + 1).padStart(2, '0')}</span>
                <span className={`badge${s.ours ? ' badge-ink' : ''}`}>{s.ours ? 'Ours' : 'Flow-Py'}</span>
              </span>
              <h3>{s.title}</h3>
              <p>{s.text}</p>
            </li>
          ))}
        </ol>

        <div className="tn-card tn-spec" role="group" aria-labelledby="tn-spec">
          <div className="tn-card-head tn-spec-head">
            <h3 id="tn-spec">Settings we run with</h3>
            <span className="tn-code">MODEL v1 · FLOW-PY 27AD81D</span>
          </div>
          <dl>
            {SETTINGS.map((s) => (
              <div key={s.k}>
                <dt>{s.k}</dt>
                <dd>
                  {s.v}
                  <small>{s.note}</small>
                </dd>
              </div>
            ))}
          </dl>
        </div>
      </Section>

      <Section n="04" id="tn-limits" title="Where the model stops">
        <div className="tn-prose">
          <p>A model is a second pair of eyes on the map, not a verdict. It knows the shape of the ground. It doesn’t know today’s snow.</p>
        </div>
        <div className="tn-limits">
          <h3>What it can miss</h3>
          <ul>
            <li>Slopes too small for a 10 m grid: a roll-over, a gully wall, a creek bank. Small slopes still bury people.</li>
            <li>Cornices, and loading from today’s wind.</li>
            <li>Forest, which can slow or stop a slide. The model treats every slope as open.</li>
            <li>Elevation bands. For now, a problem counts on its aspects at every elevation.</li>
            <li>Anything the forecast, the snowpack, or your own eyes tell you on the day.</li>
          </ul>
        </div>
      </Section>

      <Section n="05" id="tn-bench" title="On the lab bench">
        <div className="tn-prose">
          <p>
            Terrain is the part of the avalanche problem that never changes. Snow and wind change every day. These are the models we’re
            working on next. They aren’t in the app yet.
          </p>
        </div>
        <div className="tn-bench">
          <article className="tn-card tn-exp">
            <div className="tn-exp-top">
              <span className="tn-code">LAB-02 · SNOWPACK</span>
              <span className="badge">In development</span>
            </div>
            <h3>A snowpack you can see into</h3>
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
              <text x="200" y="50.5" className="tn-svg-label tn-svg-small">
                buried weak layer
              </text>
              <text x="8" y="75" className="tn-svg-note">
                old snow
              </text>
            </svg>
            <p>
              Layered snowpack models build the season’s snow day by day from weather: when a weak layer formed, how deep it’s buried, and
              whether it’s getting stronger. The goal is to show how the snowpack under your route probably got this way.
            </p>
          </article>
          <article className="tn-card tn-exp">
            <div className="tn-exp-top">
              <span className="tn-code">LAB-03 · WIND</span>
              <span className="badge">In development</span>
            </div>
            <h3>Where the wind put the snow</h3>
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
            <p>
              Wind moves more snow than any storm drops on a lee slope. A wind transport model reads the forecast winds against the terrain
              to estimate which slopes are being loaded, so “wind slab on NE” can become a map.
            </p>
          </article>
        </div>
      </Section>

      <Section n="06" id="tn-refs" title="Further reading">
        <ol className="tn-refs">
          <li>
            D’Amboise, C. J. L., Neuhauser, M., Teich, M., Huber, A., Kofler, A., Perzl, F., Fromm, R., Kleemayr, K., and Fischer, J.-T.
            (2022). Flow-Py v1.0: a customizable, open-source simulation tool to estimate runout and intensity of gravitational mass flows.{' '}
            <i>Geoscientific Model Development</i>, 15.
          </li>
          <li>
            Lied, K., and Bakkehøi, S. (1980). Empirical calculations of snow-avalanche run-out distance based on topographic parameters.{' '}
            <i>Journal of Glaciology</i>, 26(94).
          </li>
          <li>
            Heim, A. (1932). <i>Bergsturz und Menschenleben</i>. Zürich: Fretz &amp; Wasmuth.
          </li>
          <li>
            AvaFrame, the open avalanche framework:{' '}
            <a href="https://avaframe.org" target="_blank" rel="noreferrer">
              avaframe.org
              <Icon name="external" size={11} />
            </a>
            .
          </li>
          <li>U.S. Geological Survey, 3D Elevation Program, 1/3 arc-second DEM (public domain).</li>
        </ol>
        <p className="tn-fine">Flow-Py © its authors, GPL-3.0. ColdSmoke Labs isn’t affiliated with BFW or AvaFrame.</p>
      </Section>
    </>
  )
}
