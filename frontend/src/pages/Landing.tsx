import type { ReactNode } from 'react'
import { OvList, OverviewCard, Progress } from '../components/Overview'
import Rose, { problemColor } from '../components/Rose'
import SnowProfilePlot, { PlotLayer } from '../components/SnowProfilePlot'
import { INDEPENDENCE_NOTE, LegalLinks } from '../components/SiteFooter'
import { COPYRIGHT_LINE } from '../api/legal'
import { IS_DEMO, enterDemo } from '../api/demo'
import { navigate } from '../api/route'

type Props = {
  onStartTrip: () => void
}

const FLOW = [
  { where: 'At home', field: false, title: 'Plan the trip', body: 'The party, the conditions, the route, and what happens if it goes wrong.' },
  { where: 'Field book', field: true, title: 'Copy the essentials', body: 'Route, turnaround, problems, and concerns go on paper before you leave.' },
  { where: 'On the tour', field: true, title: 'Note what you see', body: 'Observations, tests, and plan changes, jotted by hand.' },
  { where: 'At home', field: false, title: 'Write up the day', body: 'Turn your notes into timestamped, located entries in Tour.' },
  { where: 'At home', field: false, title: 'Reflect', body: 'Reflect on decision points and capture what you’d change.' },
]

// Example content for the hero card and the Tour / Reflect panels. Marked as
// examples on the page; none of it is a real trip.
const EXAMPLE_PROBLEMS = [
  { name: 'Wind slab', cells: ['N:ALP', 'NE:ALP', 'E:ALP', 'NE:NTL', 'E:NTL'] },
  { name: 'Persistent slab', cells: ['NW:NTL', 'N:NTL', 'N:BTL'] },
]

// An authored pit: a fresh wind slab over a thin facet layer at 40–44 cm. The
// ECT below fractured at 40 cm, the top of that layer, where the slab sits on
// it. Depths are from the snow surface.
const EXAMPLE_PIT_DEPTH = 115
const EXAMPLE_PIT: PlotLayer[] = [
  { id: '1', top: 0, bottom: 12, hardness: 'F', grain_form: 'DFdc', grain_size: '1' },
  { id: '2', top: 12, bottom: 40, hardness: '1F', grain_form: 'RGwp', grain_size: '0.5' },
  { id: '3', top: 40, bottom: 44, hardness: '4F-', grain_form: 'FCso', grain_size: '1.5', concern: true },
  { id: '4', top: 44, bottom: 78, hardness: 'P', grain_form: 'RGsr', grain_size: '0.5' },
  { id: '5', top: 78, bottom: 100, hardness: '1F+', grain_form: 'FCxr', grain_size: '1.5' },
  { id: '6', top: 100, bottom: 115, hardness: '4F', grain_form: 'DHcp', grain_size: '3' },
]

function Phase({
  name,
  heading,
  lede,
  points,
  children,
}: {
  name: string
  heading: string
  lede: string
  points: string[]
  children: ReactNode
}) {
  return (
    <section className="lp-phase" aria-labelledby={`lp-${name}`}>
      <div className="lp-phase-text">
        <h2 id={`lp-${name}`}>
          <span className="lp-phase-tag">{name}</span> {heading}
        </h2>
        <p>{lede}</p>
        <ul className="lp-points">
          {points.map((p) => (
            <li key={p}>{p}</li>
          ))}
        </ul>
      </div>
      {children}
    </section>
  )
}

export default function Landing({ onStartTrip }: Props) {
  return (
    <div className="landing">
      <section className="lp-hero">
        <img
          src="/images/hero-pine-trees-1920.webp"
          srcSet="/images/hero-pine-trees-1280.webp 1280w, /images/hero-pine-trees-1920.webp 1920w, /images/hero-pine-trees-2560.webp 2560w"
          sizes="100vw"
          width={1920}
          height={1280}
          fetchPriority="high"
          alt="Snow-covered peaks and pine trees under a blue sky"
        />
        <div className="lp-hero-in">
          <div className="lp-hero-copy">
            <h1>Do the thinking before the skin track.</h1>
            <p>
              ColdSmoke Labs is the desktop companion to your field book. Work through your plan at home, carry the essentials uphill on paper,
              and come home to one connected record of the tour.
            </p>
            <div className="lp-ctas">
              <button className="btn btn-accent btn-lg" onClick={onStartTrip}>
                Start a trip
              </button>
              {/* No account needed: the whole app on sample trips (api/demo.ts). */}
              <button className="btn btn-ghost btn-lg" onClick={() => (IS_DEMO ? navigate({ view: 'trips', sub: { kind: 'home' } }) : enterDemo())}>
                {IS_DEMO ? 'Back to the demo' : 'Try the demo'}
              </button>
            </div>
          </div>
          <div className="lp-hero-card">
            <OverviewCard
              label="Example trip overview"
              title="Red Lady Bowl"
              meta={<><span className="mono">Sheet 005</span> · Colorado · CBAC · Jan 10, 2026</>}
            >
              <Progress steps={['done', 'done', 'done', 'done', 'done']} label="Plan" value="12 of 12" />
              <OvList
                rows={[
                  { label: 'Party', value: '4 members' },
                  { label: 'Forecast danger', value: 'Moderate' },
                ]}
              />
              <div className="ov-roses">
                <p className="ov-rose-source">
                  <span>Avalanche center</span>
                  <span>CBAC</span>
                </p>
                <div className="ov-rose-grid">
                  {EXAMPLE_PROBLEMS.map((p, i) => (
                    <figure key={p.name} className="ov-rose">
                      <Rose cells={p.cells} color={problemColor(i)} />
                      <figcaption>
                        <i style={{ background: problemColor(i) }} aria-hidden="true" />
                        {p.name}
                      </figcaption>
                    </figure>
                  ))}
                </div>
              </div>
              <OvList
                rows={[
                  { label: 'Terrain', value: 'Some avalanche terrain' },
                  { label: 'Turnaround', value: '13:00 · Second bench' },
                ]}
              />
            </OverviewCard>
          </div>
        </div>
        <p className="lp-credit">
          Photo by{' '}
          <a
            href="https://unsplash.com/@rareair?utm_source=unsplash&utm_medium=referral&utm_content=creditCopyText"
            target="_blank"
            rel="noopener noreferrer"
          >
            Doug Duffee
          </a>{' '}
          on{' '}
          <a
            href="https://unsplash.com/photos/pine-trees-under-white-and-blue-sky-Glhx0spvqXI?utm_source=unsplash&utm_medium=referral&utm_content=creditCopyText"
            target="_blank"
            rel="noopener noreferrer"
          >
            Unsplash
          </a>
        </p>
      </section>

      <main className="lp-wrap" id="how-it-works">
        <div className="lp-intro">
          <h2>A trip planner with room to think, and a complete record of every tour.</h2>
          <p>
            Field book prompts are short by design. ColdSmoke Labs gives each one room to be worked through in depth, with your group, before
            and after the tour.
          </p>
        </div>

        <ol className="lp-flow">
          {FLOW.map((s, i) => (
            <li key={s.title} className={s.field ? 'is-field' : undefined}>
              <div className="lp-flow-top">
                <span className="mono">{i + 1}</span>
                <span className="lp-where">{s.where}</span>
              </div>
              <h3>{s.title}</h3>
              <p>{s.body}</p>
            </li>
          ))}
        </ol>

        <Phase
          name="Plan"
          heading="Prepare before you leave."
          lede="Every section of the plan is its own card, and the overview fills in as you go, so the whole trip is readable at a glance."
          points={['Who’s going, and what each person wants from the day', 'The forecast’s problems, placed by aspect and elevation', 'A route drawn on the map, with the slopes to stay off', 'What happens if something goes wrong']}
        >
          <figure className="lp-panel lp-shot" aria-label="Example plan">
            <div className="lp-panel-head">
              <strong>Plan · Red Lady Bowl</strong>
              <span className="lp-panel-note">Example</span>
            </div>
            <img
              src="/images/plan-preview-2400.webp"
              srcSet="/images/plan-preview-1200.webp 1200w, /images/plan-preview-2400.webp 2400w"
              sizes="(min-width: 900px) 680px, 100vw"
              width={2400}
              height={1976}
              alt="The Plan tab’s Conditions section: the forecast danger set to Moderate and two avalanche problems placed on their aspect-elevation roses, beside the trip overview card that draws each problem’s rose"
              loading="lazy"
            />
          </figure>
        </Phase>

        <Phase
          name="Tour"
          heading="Write up the day while it’s fresh."
          lede="Your hand notes become entries with a time, a place, and a reason they matter."
          points={['Field observations and red flags', 'Snow profiles, layer by layer, and stability tests', 'Plan changes and tactics used to reduce risk']}
        >
          <div className="lp-panel" aria-label="Example field record">
            <div className="lp-panel-head">
              <strong>Field record</strong>
              <span className="lp-panel-note">Example</span>
            </div>
            <ol className="entries">
              <li className="entry">
                <div className="entry-when">
                  <span className="mono">OBS-01</span>
                  <time>10:42</time>
                </div>
                <div className="entry-body">
                  <div className="badges">
                    <span className="badge">Red flag</span>
                  </div>
                  <h3 className="entry-title">Shooting cracks on a wind-loaded rollover</h3>
                </div>
              </li>
              <li className="entry">
                <div className="entry-when">
                  <span className="mono">PIT-01</span>
                  <time>11:05</time>
                </div>
                <div className="entry-body">
                  <div className="badges">
                    <span className="badge">Snow profile</span>
                  </div>
                  <h3 className="entry-title">Facets under the wind slab</h3>
                  <div className="lp-pit">
                    <div className="sp-wrap">
                      <SnowProfilePlot layers={EXAMPLE_PIT} snowDepth={EXAMPLE_PIT_DEPTH} plotHeight={190} />
                    </div>
                    <div className="lp-pit-notes">
                      <dl className="facts">
                        <div>
                          <dt>Aspect</dt>
                          <dd>NE</dd>
                        </div>
                        <div>
                          <dt>Slope</dt>
                          <dd>32°</dd>
                        </div>
                        <div>
                          <dt>Elevation</dt>
                          <dd>11,250 ft</dd>
                        </div>
                        <div>
                          <dt>Snow depth</dt>
                          <dd>115 cm</dd>
                        </div>
                      </dl>
                    </div>
                  </div>
                </div>
              </li>
              <li className="entry">
                <div className="entry-when">
                  <span className="mono">TEST-01</span>
                  <time>11:20</time>
                </div>
                <div className="entry-body">
                  <div className="badges">
                    <span className="badge">Extended column test</span>
                  </div>
                  <h3 className="entry-title">ECTP 14 down 40 cm</h3>
                  <dl className="facts">
                    <div>
                      <dt>Aspect</dt>
                      <dd>NE</dd>
                    </div>
                    <div>
                      <dt>Slope</dt>
                      <dd>32°</dd>
                    </div>
                    <div>
                      <dt>Elevation</dt>
                      <dd>11,250 ft</dd>
                    </div>
                  </dl>
                </div>
              </li>
            </ol>
          </div>
        </Phase>

        <Phase
          name="Reflect"
          heading="Close the loop."
          lede="Reflections link back to the observations behind them, so next season you can see why you decided what you did."
          points={['Summarize the trip', 'Reflect on each decision point', 'Capture lessons for next time']}
        >
          <figure className="lp-panel lp-map" aria-label="Example trip map">
            <div className="lp-panel-head">
              <strong>Trip map · Red Lady Bowl</strong>
              <span className="lp-panel-note">Example</span>
            </div>
            <img
              src="/images/reflect-map-2240.webp"
              srcSet="/images/reflect-map-1120.webp 1120w, /images/reflect-map-2240.webp 2240w"
              sizes="(min-width: 1200px) 1120px, 100vw"
              width={2240}
              height={1400}
              alt="Trip map of Red Lady Bowl on Mount Emmons: the planned route dashed in grey, the recorded track in black, a slope to avoid shaded red below the summit, and two observations and a stability test pinned along the track"
              loading="lazy"
            />
            <div className="lp-map-key">
              <span>
                <i className="lp-key-plan" aria-hidden="true" />
                Planned route
              </span>
              <span>
                <i className="lp-key-track" aria-hidden="true" />
                Recorded track
              </span>
              <span>
                <i className="lp-key-area" aria-hidden="true" />
                Slope to avoid
              </span>
              <span>
                <i className="lp-key-pin" aria-hidden="true" />
                Field record
              </span>
            </div>
            <div className="lp-lesson">
              <span>Decision point · AREA-01</span>
              <strong>Skirted the slope we planned to avoid.</strong> The wind-loaded ridge at OBS-02 and the shooting
              cracks at OBS-03 reaffirmed our plan to avoid AREA-01.
            </div>
            <figcaption>Map © OpenFreeMap, © OpenStreetMap contributors</figcaption>
          </figure>
        </Phase>
      </main>

      <footer className="lp-close">
        <div className="lp-close-in">
          <div>
            <h2>Your next tour starts at home.</h2>
            <p>
              ColdSmoke Labs structures and records your group’s thinking. It doesn’t rate hazard or make go/no-go calls, and it’s no substitute
              for avalanche education and experience.
            </p>
          </div>
          <button className="btn btn-accent btn-lg" onClick={onStartTrip}>
            Start a trip
          </button>
          <div className="lp-fine">
            <span>{COPYRIGHT_LINE}</span>
            <LegalLinks />
            <span className="lp-fine-note">{INDEPENDENCE_NOTE}</span>
          </div>
        </div>
      </footer>
    </div>
  )
}
