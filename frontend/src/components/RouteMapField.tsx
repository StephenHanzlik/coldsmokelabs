import { ChangeEvent, FormEvent, useEffect, useId, useMemo, useRef, useState } from 'react'
import { api } from '../api/client'
import { ProfilePoint, ROUTE_FILE_ACCEPT, RouteFileError, parseRouteFile, routeProfile, routeStats } from '../api/routeFile'
import { BandKey, TreelineBand, bandOf, defaultTreelineFt, ftToM, mToFt, treelineFor } from '../api/treeline'
import type { Trip, TripRoute } from '../api/types'
import Icon from './Icon'
import RouteMap from './RouteMap'
import RouteProfile from './RouteProfile'

// The route map under Plan 3.0's "Route, with check-in stops" field: the map,
// its elevation profile shaded by elevation band, and a row of facts. The
// route is drawn in a mapping tool and imported as a file; it's saved to the
// API straight away, apart from the plan draft.

type Status = 'loading' | 'load-error' | 'ready' | 'saving'

const MI = 1609.344
const fmtFt = (ft: number) => (Math.round(ft / 10) * 10).toLocaleString('en-US')

export default function RouteMapField({ trip, onTripChange }: { trip: Trip; onTripChange: (trip: Trip) => void }) {
  const [route, setRoute] = useState<TripRoute | null>(null)
  const [status, setStatus] = useState<Status>('loading')
  const [error, setError] = useState<string | null>(null)
  const [attempt, setAttempt] = useState(0)
  const fileInput = useRef<HTMLInputElement>(null)

  useEffect(() => {
    let live = true
    setStatus('loading')
    api
      .getRoute(trip.id)
      .then((r) => {
        if (!live) return
        setRoute(r)
        setStatus('ready')
      })
      .catch(() => live && setStatus('load-error'))
    return () => {
      live = false
    }
  }, [trip.id, attempt])

  const chooseFile = () => fileInput.current?.click()

  async function onFile(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0]
    // Clear the input so picking the same file again still fires a change.
    e.target.value = ''
    if (!file) return
    setError(null)
    let geojson
    try {
      geojson = parseRouteFile(file.name, await file.text())
    } catch (err) {
      setError(err instanceof RouteFileError ? err.message : 'That file couldn’t be read. Choose a GPX, KML, or GeoJSON file.')
      return
    }
    setStatus('saving')
    try {
      setRoute(await api.saveRoute(trip.id, { file_name: file.name, geojson }))
    } catch {
      setError('The route couldn’t be saved. Check your connection and try again.')
    } finally {
      setStatus('ready')
    }
  }

  async function remove() {
    setError(null)
    setStatus('saving')
    try {
      await api.deleteRoute(trip.id)
      setRoute(null)
    } catch {
      setError('The route couldn’t be removed. Try again.')
    } finally {
      setStatus('ready')
    }
  }

  const saving = status === 'saving'

  return (
    <div className="route-map">
      <input
        ref={fileInput}
        type="file"
        accept={ROUTE_FILE_ACCEPT}
        onChange={onFile}
        hidden
        aria-label="Route file (GPX, KML, or GeoJSON)"
      />

      {status === 'loading' && <p className="help">Loading route map…</p>}

      {status === 'load-error' && (
        <p className="callout callout-error" role="alert">
          The route map couldn’t be loaded.{' '}
          <button type="button" className="link-btn" onClick={() => setAttempt((n) => n + 1)}>
            Try again
          </button>
        </p>
      )}

      {(status === 'ready' || saving) && !route && (
        <div className="route-empty">
          <button type="button" className="btn btn-dashed btn-sm" onClick={chooseFile} disabled={saving}>
            <Icon name="plus" size={14} />
            {saving ? 'Saving route…' : 'Add route map'}
          </button>
          <p className="help">GPX, KML, or GeoJSON exported from CalTopo, Gaia GPS, onX, or similar. Waypoints show as labels on the map.</p>
        </div>
      )}

      {route && (
        <figure className="route-figure">
          <RouteMap geojson={route.geojson} fitKey={route.updated_at} />
          <RouteDetails route={route} trip={trip} onTripChange={onTripChange} />
          <figcaption className="route-file-row">
            <span className="route-file" title={route.file_name}>
              {route.file_name}
            </span>
            {saving ? (
              <span>Saving…</span>
            ) : (
              <>
                <button type="button" className="link-btn" onClick={chooseFile}>
                  Replace
                </button>
                <button type="button" className="link-btn" onClick={remove}>
                  Remove
                </button>
              </>
            )}
          </figcaption>
        </figure>
      )}

      {error && (
        <p className="callout callout-error" role="alert">
          {error}
        </p>
      )}
    </div>
  )
}

// Miles of the route in each band, judged by each stretch's mid elevation.
function milesByBand(points: ProfilePoint[], band: TreelineBand): Record<BandKey, number> {
  const out: Record<BandKey, number> = { BTL: 0, NTL: 0, ALP: 0 }
  for (let i = 1; i < points.length; i++) {
    const mid = mToFt((points[i - 1].eleM + points[i].eleM) / 2)
    out[bandOf(mid, band)] += (points[i].distM - points[i - 1].distM) / MI
  }
  return out
}

function RouteDetails({ route, trip, onTripChange }: { route: TripRoute; trip: Trip; onTripChange: (trip: Trip) => void }) {
  const stats = useMemo(() => routeStats(route.geojson), [route.geojson])
  const points = useMemo(() => routeProfile(route.geojson), [route.geojson])
  const band = treelineFor(trip)
  const hasProfile = points.length >= 2
  const miles = hasProfile && band ? milesByBand(points, band) : null
  const bandOrder: BandKey[] = ['BTL', 'NTL', 'ALP']

  return (
    <>
      {hasProfile ? (
        <RouteProfile points={points} band={band} />
      ) : (
        <p className="help">This file has no elevations, so there’s no profile.</p>
      )}
      <dl className="route-stats">
        <div>
          <dt>Distance</dt>
          <dd>{(stats.distanceM / MI).toFixed(1)} mi</dd>
        </div>
        <div>
          <dt>Climb</dt>
          <dd>{stats.gainM !== null ? `+${fmtFt(mToFt(stats.gainM))} ft` : '—'}</dd>
        </div>
        <div>
          <dt>High point</dt>
          <dd>
            {stats.highM !== null ? `${fmtFt(mToFt(stats.highM))} ft` : '—'}
            {stats.highM !== null && band && <small> {bandOf(mToFt(stats.highM), band)}</small>}
          </dd>
        </div>
        <div>
          <dt>Miles by band</dt>
          <dd>
            {miles
              ? bandOrder
                  .filter((k) => miles[k] >= 0.05)
                  .map((k) => `${k} ${miles[k].toFixed(1)}`)
                  .join(' · ')
              : '—'}
          </dd>
        </div>
      </dl>
      {hasProfile && <TreelineControl trip={trip} band={band} onTripChange={onTripChange} />}
    </>
  )
}

// Shows which near-treeline band shades the profile, and lets the trip set its own.
function TreelineControl({ trip, band, onTripChange }: { trip: Trip; band: TreelineBand | null; onTripChange: (trip: Trip) => void }) {
  const id = useId()
  const [editing, setEditing] = useState(false)
  const [low, setLow] = useState('')
  const [high, setHigh] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const hasDefault = defaultTreelineFt(trip.state) !== null

  function startEdit() {
    setLow(band ? String(band.lowFt) : '')
    setHigh(band ? String(band.highFt) : '')
    setError(null)
    setEditing(true)
  }

  async function save(next: { treeline_low_m: number | null; treeline_high_m: number | null }) {
    setBusy(true)
    setError(null)
    try {
      onTripChange(await api.updateTripTreeline(trip.id, next))
      setEditing(false)
    } catch {
      setError('The treeline band couldn’t be saved. Try again.')
    } finally {
      setBusy(false)
    }
  }

  function submit(e: FormEvent) {
    e.preventDefault()
    const lo = Number(low)
    const hi = Number(high)
    if (low.trim() === '' || high.trim() === '' || !Number.isFinite(lo) || !Number.isFinite(hi)) {
      setError('Enter both elevations in feet.')
      return
    }
    if (lo < 0 || lo >= hi) {
      setError('The lower edge has to be below the upper edge.')
      return
    }
    if (hi > 29000) {
      setError('Enter the elevations in feet.')
      return
    }
    save({ treeline_low_m: ftToM(lo), treeline_high_m: ftToM(hi) })
  }

  if (editing) {
    return (
      <form className="treeline-form" onSubmit={submit}>
        <label htmlFor={`${id}-lo`}>Near treeline from</label>
        <input id={`${id}-lo`} className="input input-sm" type="number" inputMode="numeric" step={50} min={0} value={low} onChange={(e) => setLow(e.target.value)} />
        <label htmlFor={`${id}-hi`}>to</label>
        <input id={`${id}-hi`} className="input input-sm" type="number" inputMode="numeric" step={50} min={0} value={high} onChange={(e) => setHigh(e.target.value)} />
        <span>ft</span>
        <button type="submit" className="btn btn-primary btn-sm" disabled={busy}>
          {busy ? 'Saving…' : 'Save'}
        </button>
        <button type="button" className="btn btn-quiet btn-sm" onClick={() => setEditing(false)} disabled={busy}>
          Cancel
        </button>
        {error && (
          <p className="treeline-error" role="alert">
            {error}
          </p>
        )}
      </form>
    )
  }

  return (
    <p className="treeline-note">
      {band ? (
        <>
          Near treeline{' '}
          <strong>
            {band.lowFt.toLocaleString('en-US')}–{band.highFt.toLocaleString('en-US')} ft
          </strong>
          {band.source === 'default'
            ? `, a rough default for ${band.stateLabel}. Match it to the elevation bands in your avalanche forecast.`
            : ', set for this trip.'}{' '}
        </>
      ) : (
        <>Set the near-treeline band to shade the profile by elevation band. </>
      )}
      <button type="button" className="link-btn" onClick={startEdit}>
        {band ? 'Change' : 'Set treeline'}
      </button>
      {band?.source === 'trip' && (
        <>
          {' '}
          <button
            type="button"
            className="link-btn"
            disabled={busy}
            onClick={() => save({ treeline_low_m: null, treeline_high_m: null })}
          >
            {hasDefault ? `Use ${band.stateLabel} default` : 'Clear'}
          </button>
        </>
      )}
      {error && <span className="treeline-error"> {error}</span>}
    </p>
  )
}
