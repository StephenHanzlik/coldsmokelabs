import { describe, expect, it } from 'vitest'
import type { RouteGeoJSON } from '../src/api/types'
import { routeToGpx } from '../src/api/routeFile'

describe('routeToGpx', () => {
  const route: RouteGeoJSON = {
    type: 'FeatureCollection',
    features: [
      {
        type: 'Feature',
        properties: {},
        geometry: { type: 'LineString', coordinates: [[-107.0151, 38.8853, 3010.2], [-107.02, 38.89, 3120]] },
      },
      { type: 'Feature', properties: { name: 'Top & out' }, geometry: { type: 'Point', coordinates: [-107.02, 38.89] } },
    ],
  }

  it('writes each line as a track, with its elevations', () => {
    const gpx = routeToGpx(route, 'Drawn route')
    expect(gpx).toContain('<trkpt lat="38.8853" lon="-107.0151"><ele>3010.2</ele></trkpt>')
    expect(gpx).toContain('<trkpt lat="38.89" lon="-107.02"><ele>3120</ele></trkpt>')
    expect(gpx).toContain('<trk>\n    <name>Drawn route</name>')
  })

  it('writes waypoints, and escapes names', () => {
    const gpx = routeToGpx(route, 'A <plan>')
    expect(gpx).toContain('<wpt lat="38.89" lon="-107.02"><name>Top &amp; out</name></wpt>')
    expect(gpx).toContain('<metadata><name>A &lt;plan&gt;</name></metadata>')
  })

  it('leaves out elevations a line doesn’t have', () => {
    const flat: RouteGeoJSON = {
      type: 'FeatureCollection',
      features: [{ type: 'Feature', properties: {}, geometry: { type: 'LineString', coordinates: [[1, 2], [3, 4]] } }],
    }
    expect(routeToGpx(flat, 'x')).toContain('<trkpt lat="2" lon="1"></trkpt>')
  })
})
