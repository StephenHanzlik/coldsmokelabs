import { useId, useState } from 'react'
import PickMap from '../map/PickMap'

export interface PlaceValue {
  name: string
  lat: number | null
  lon: number | null
}

// A place name plus an optional point. The map stays folded until asked for,
// since most write-ups only need the name.
export default function LocationPicker({ value, onChange }: { value: PlaceValue; onChange: (next: PlaceValue) => void }) {
  const id = useId()
  const [geoError, setGeoError] = useState<string | null>(null)
  const hasPoint = value.lat !== null && value.lon !== null
  const [showMap, setShowMap] = useState(hasPoint)

  function setPoint(lat: number, lon: number) {
    onChange({ ...value, lat, lon })
  }

  function useMyLocation() {
    setGeoError(null)
    setShowMap(true)
    if (!navigator.geolocation) {
      setGeoError('This browser can’t share its location. Click the map instead.')
      return
    }
    navigator.geolocation.getCurrentPosition(
      (pos) => setPoint(pos.coords.latitude, pos.coords.longitude),
      () => setGeoError('Couldn’t get your location. Click the map instead.'),
      { enableHighAccuracy: true, timeout: 15000 },
    )
  }

  return (
    <div className="field location">
      <label className="field-label" htmlFor={`${id}-name`}>
        Where
      </label>
      <input
        id={`${id}-name`}
        className="input"
        value={value.name}
        placeholder="e.g. Treeline bowl below the ridge"
        onChange={(e) => onChange({ ...value, name: e.target.value })}
      />
      <div className="location-actions">
        <button type="button" className="link-btn" aria-expanded={showMap} onClick={() => setShowMap((s) => !s)}>
          {showMap ? 'Hide map' : hasPoint ? 'Show point on map' : 'Add a point on the map'}
        </button>
        {showMap && (
          <button type="button" className="link-btn" onClick={useMyLocation}>
            Use my location
          </button>
        )}
        {hasPoint && (
          <>
            <span className="mono location-coords">
              {(value.lat as number).toFixed(4)}, {(value.lon as number).toFixed(4)}
            </span>
            <button type="button" className="link-btn" onClick={() => onChange({ ...value, lat: null, lon: null })}>
              Clear point
            </button>
          </>
        )}
      </div>
      {showMap && (
        <PickMap
          className="map-box"
          label="Pick a point"
          zoom={9}
          point={hasPoint ? { lat: value.lat as number, lon: value.lon as number } : null}
          onPick={setPoint}
        />
      )}
      {geoError && <p className="help">{geoError}</p>}
    </div>
  )
}
