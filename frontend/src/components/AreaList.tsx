import type { MapArea } from '../api/types'
import { areaAcres, areaCode, formatAcres } from '../map/useDrawAreas'

// The areas drawn on a map, one row each: the code its label shows
// (AREA-01), a name to give it, its size, and Remove. Codes follow the list's
// order, as on the map.

export default function AreaList({
  areas,
  onChange,
  selected,
  label = 'Areas',
}: {
  areas: MapArea[]
  /** Without it the rows only read. */
  onChange?: (areas: MapArea[]) => void
  /** Areas selected on the map, marked in the list. */
  selected?: Set<string>
  label?: string
}) {
  if (areas.length === 0) return null
  const rename = (id: string, title: string) => onChange?.(areas.map((a) => (a.id === id ? { ...a, title } : a)))
  const remove = (id: string) => onChange?.(areas.filter((a) => a.id !== id))

  return (
    <ul className="area-list" aria-label={label}>
      {areas.map((a, i) => {
        const code = areaCode(i)
        return (
          <li key={a.id} className={`area-row${selected?.has(a.id) ? ' is-selected' : ''}`}>
            <i className="area-key" aria-hidden="true" />
            <b className="area-code">{code}</b>
            {onChange ? (
              <input
                className="input input-sm area-name"
                value={a.title}
                placeholder="Name this area"
                aria-label={`${code} name`}
                onChange={(e) => rename(a.id, e.target.value)}
              />
            ) : (
              <span className="area-name">{a.title.trim() || 'Unnamed'}</span>
            )}
            <span className="area-size mono">{formatAcres(areaAcres(a))}</span>
            {onChange && (
              <button type="button" className="link-btn" onClick={() => remove(a.id)}>
                Remove
              </button>
            )}
          </li>
        )
      })}
    </ul>
  )
}
