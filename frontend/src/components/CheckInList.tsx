import type { MapPoint } from '../api/types'
import { checkInCode } from '../map/useCheckInPins'

// A plan's check-ins, one row each: the code its pin shows (CHK-01), a name
// to give it, and Remove. Codes follow the list's order, as on the map.
// Without onChange the rows only read.

export default function CheckInList({
  points,
  onChange,
  label = 'Check-ins',
}: {
  points: MapPoint[]
  onChange?: (points: MapPoint[]) => void
  label?: string
}) {
  if (points.length === 0) return null
  const rename = (id: string, title: string) => onChange?.(points.map((p) => (p.id === id ? { ...p, title } : p)))
  const remove = (id: string) => onChange?.(points.filter((p) => p.id !== id))

  return (
    <ul className="area-list" aria-label={label}>
      {points.map((p, i) => {
        const code = checkInCode(i)
        return (
          <li key={p.id} className="area-row">
            <i className="pin-key pin-key-check-in" aria-hidden="true" />
            <b className="area-code">{code}</b>
            {onChange ? (
              <>
                <input
                  className="input input-sm area-name"
                  value={p.title}
                  placeholder="Name this check-in"
                  aria-label={`${code} name`}
                  onChange={(e) => rename(p.id, e.target.value)}
                />
                <button type="button" className="link-btn" onClick={() => remove(p.id)}>
                  Remove
                </button>
              </>
            ) : (
              <span className="area-name">{p.title.trim() || 'Unnamed'}</span>
            )}
          </li>
        )
      })}
    </ul>
  )
}
