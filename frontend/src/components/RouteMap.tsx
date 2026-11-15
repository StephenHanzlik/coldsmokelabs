import { Fragment, useMemo } from 'react'
import { CircleMarker, MapContainer, Marker, Polyline, TileLayer, Tooltip } from 'react-leaflet'
import L from 'leaflet'
import 'leaflet/dist/leaflet.css'
import type { RouteGeoJSON, RouteLineFeature, RouteWaypointFeature } from '../api/types'

// Read-only map of an imported route: the line in graphite over topo tiles,
// a white square at the start, and the file's waypoints as labelled dots.
// An overlay route (the planned route under a recorded track, in Debrief) is
// drawn dashed in grey beneath it.

const INK = '#1c1f22'
const FIELD = '#8c9295'

const startIcon = L.divIcon({ className: 'route-start', iconSize: [14, 14] })

const latLng = (c: number[]): [number, number] => [c[1], c[0]]

const linesOf = (g: RouteGeoJSON) => g.features.filter((f): f is RouteLineFeature => f.geometry.type === 'LineString')

export default function RouteMap({ geojson, overlay, fitKey }: { geojson: RouteGeoJSON; overlay?: RouteGeoJSON | null; fitKey: string }) {
  const { lines, overlayLines, waypoints, bounds } = useMemo(() => {
    const lines = linesOf(geojson)
    const overlayLines = overlay ? linesOf(overlay) : []
    const waypoints = geojson.features.filter((f): f is RouteWaypointFeature => f.geometry.type === 'Point')
    const all = [
      ...lines.flatMap((l) => l.geometry.coordinates),
      ...overlayLines.flatMap((l) => l.geometry.coordinates),
      ...waypoints.map((w) => w.geometry.coordinates),
    ]
    return { lines, overlayLines, waypoints, bounds: L.latLngBounds(all.map(latLng)) }
  }, [geojson, overlay])

  const start = lines[0]?.geometry.coordinates[0]

  return (
    <MapContainer
      // Remount when the route is replaced, so the map fits the new one.
      key={fitKey}
      bounds={bounds}
      boundsOptions={{ padding: [28, 28] }}
      scrollWheelZoom={false}
      className="route-map-box"
    >
      <TileLayer
        attribution='Map data &copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors, SRTM · Style &copy; <a href="https://opentopomap.org">OpenTopoMap</a> (CC-BY-SA)'
        url="https://{s}.tile.opentopomap.org/{z}/{x}/{y}.png"
        maxZoom={17}
      />
      {overlayLines.map((l, i) => {
        const positions = l.geometry.coordinates.map(latLng)
        return (
          <Fragment key={`o${i}`}>
            <Polyline positions={positions} pathOptions={{ color: '#fff', weight: 6, opacity: 0.85, lineJoin: 'round' }} interactive={false} />
            <Polyline positions={positions} pathOptions={{ color: FIELD, weight: 3, dashArray: '8 7', lineJoin: 'round' }} interactive={false} />
          </Fragment>
        )
      })}
      {lines.map((l, i) => {
        const positions = l.geometry.coordinates.map(latLng)
        return (
          <Fragment key={i}>
            <Polyline positions={positions} pathOptions={{ color: '#fff', weight: 7, opacity: 0.9, lineJoin: 'round' }} interactive={false} />
            <Polyline positions={positions} pathOptions={{ color: INK, weight: 3.5, lineJoin: 'round' }} interactive={false} />
          </Fragment>
        )
      })}
      {start && <Marker position={latLng(start)} icon={startIcon} interactive={false} />}
      {waypoints.map((w, i) => (
        <CircleMarker
          key={i}
          center={latLng(w.geometry.coordinates)}
          radius={5}
          pathOptions={{ color: '#fff', weight: 2, fillColor: INK, fillOpacity: 1 }}
        >
          <Tooltip permanent direction="right" offset={[8, 0]} className="route-tip">
            {w.properties.name}
          </Tooltip>
        </CircleMarker>
      ))}
    </MapContainer>
  )
}
