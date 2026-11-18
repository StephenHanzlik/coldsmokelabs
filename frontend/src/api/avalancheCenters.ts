// The US avalanche centers: every forecasting operation in the Avalanche.org
// public API's map layer (api.avalanche.org/v2/public/products/map-layer),
// plus the Crested Butte Avalanche Center, which keeps itself off that
// national layer (its own layer is /map-layer/CBAC). Ids are the API's
// center_id, lowercased, so a trip's center matches the API's zones.
//
// A center's states are where its zones are, not where its office is: its
// home state first, then any neighbor that holds at least 10% of one of its
// zones, measured against Census state boundaries (2026-11-17). That's how
// Oregon gets NWAC for Mt Hood, and Nevada gets the Sierra Avalanche Center.
// The layer's own "state" field can't do this: it's the state a center
// "largely operates in", one per center (Island Park says MT; it's mostly in
// Idaho).
//
// A state's own centers come first, in the order below, and the first is the
// one a new trip starts on; neighbors' centers follow.
//
// The backend keeps the same list, as JSON, to check what a trip saves
// (backend/internal/httpapi/avalanche_centers.json); test/avalancheCenters.test.ts
// fails if the two differ.

import { US_STATES, placeName } from './states'

export interface AvalancheCenter {
  id: string
  // As the center writes it: CAIC, NWAC, ...
  abbr: string
  name: string
  url: string
  // Home state first.
  states: string[]
}

const C = (id: string, abbr: string, name: string, url: string, states: string[]): AvalancheCenter => ({ id, abbr, name, url, states })

export const AVALANCHE_CENTERS: AvalancheCenter[] = [
  // Alaska
  C('cnfaic', 'CNFAIC', 'Chugach National Forest Avalanche Center', 'https://www.cnfaic.org/', ['AK']),
  C('hpac', 'HPAC', 'Hatcher Pass Avalanche Center', 'https://hpavalanche.org/', ['AK']),
  C('vac', 'VAC', 'Valdez Avalanche Center', 'https://alaskasnow.org/valdez/', ['AK']),
  C('hac', 'HAC', 'Haines Avalanche Center', 'https://alaskasnow.org/haines-hac/', ['AK']),
  C('cac', 'CAC', 'Cordova Avalanche Center', 'https://alaskasnow.org/cordova/', ['AK']),
  C('earac', 'EARAC', 'Eastern Alaska Range Avalanche Center', 'https://alaskasnow.org/eastern-ak-range/', ['AK']),
  C('caac', 'CAAC', 'Coastal Alaska Avalanche Center', 'https://www.coastalakavalanche.org/', ['AK']),
  // Arizona
  C('kpac', 'KPAC', 'Kachina Peaks Avalanche Center', 'https://kachinapeaks.org/', ['AZ']),
  // California
  C('sac', 'SAC', 'Sierra Avalanche Center', 'https://www.sierraavalanchecenter.org/', ['CA', 'NV']),
  C('esac', 'ESAC', 'Eastern Sierra Avalanche Center', 'https://www.esavalanche.org/', ['CA']),
  C('bac', 'BAC', 'Bridgeport Avalanche Center', 'https://bridgeportavalanchecenter.org/', ['CA']),
  C('msac', 'MSAC', 'Mount Shasta Avalanche Center', 'https://www.shastaavalanche.org/', ['CA']),
  // Colorado
  C('caic', 'CAIC', 'Colorado Avalanche Information Center', 'https://avalanche.state.co.us/', ['CO']),
  C('cbac', 'CBAC', 'Crested Butte Avalanche Center', 'https://cbavalanchecenter.org/', ['CO']),
  // Idaho
  C('snfac', 'SNFAC', 'Sawtooth Avalanche Center', 'https://www.sawtoothavalanche.com/', ['ID']),
  C('pac', 'PAC', 'Payette Avalanche Center', 'https://payetteavalanche.org/', ['ID']),
  C('ipac', 'IPAC', 'Idaho Panhandle Avalanche Center', 'https://www.idahopanhandleavalanche.org/', ['ID', 'MT']),
  // Montana
  C('gnfac', 'GNFAC', 'Gallatin National Forest Avalanche Center', 'https://www.mtavalanche.com/', ['MT', 'WY', 'ID']),
  C('fac', 'FAC', 'Flathead Avalanche Center', 'https://www.flatheadavalanche.org/', ['MT']),
  C('wcmac', 'WCMAC', 'West Central Montana Avalanche Center', 'https://missoulaavalanche.org/', ['MT', 'ID']),
  // New Hampshire
  C('mwac', 'MWAC', 'Mount Washington Avalanche Center', 'https://www.mountwashingtonavalanchecenter.org/', ['NH']),
  // New Mexico
  C('tac', 'TAC', 'Taos Avalanche Center', 'https://taosavalanchecenter.org/', ['NM']),
  // New York: the Adirondack forecast, from the state's Department of
  // Environmental Conservation.
  C('nysac', 'NYSDEC', 'New York State Department of Environmental Conservation', 'https://dec.ny.gov/things-to-do/hiking/adirondack-backcountry/backcountry-information-for-adirondack-park', ['NY']),
  // Oregon. The API's id for Central Oregon is COAA; the center writes COAC.
  C('coaa', 'COAC', 'Central Oregon Avalanche Center', 'https://www.coavalanche.org/', ['OR']),
  C('wac', 'WAC', 'Wallowa Avalanche Center', 'https://www.wallowaavalanchecenter.org/', ['OR']),
  C('soaix', 'SOAIX', 'Southern Oregon Avalanche Info Exchange', 'https://www.oregonsnow.org/', ['OR']),
  // Utah
  C('uac', 'UAC', 'Utah Avalanche Center', 'https://utahavalanchecenter.org/', ['UT', 'ID']),
  // Washington
  C('nwac', 'NWAC', 'Northwest Avalanche Center', 'https://nwac.us/', ['WA', 'OR']),
  // Wyoming
  C('btac', 'BTAC', 'Bridger-Teton Avalanche Center', 'https://bridgertetonavalanchecenter.org/', ['WY', 'ID']),
  C('ewyaix', 'EWYAIX', 'Eastern Wyoming Avalanche Information Center', 'https://ewyoavalanche.org/', ['WY']),
]

// A state's centers: its own first, then neighbors' that reach into it.
export const centersIn = (state: string): AvalancheCenter[] => [
  ...AVALANCHE_CENTERS.filter((c) => c.states[0] === state),
  ...AVALANCHE_CENTERS.filter((c) => c.states.indexOf(state) > 0),
]

// The center a new trip in this state starts on, or null where there's none.
export const defaultCenter = (state: string): string | null => centersIn(state)[0]?.id ?? null

// The states a trip can be planned in: every state with a center, as
// [code, name] in the order of US_STATES.
export const CENTER_STATES: [string, string][] = US_STATES.filter(([code]) => AVALANCHE_CENTERS.some((c) => c.states.includes(code)))

export const avalancheCenter = (id: string | null | undefined): AvalancheCenter | null =>
  id ? (AVALANCHE_CENTERS.find((c) => c.id === id) ?? null) : null

/**
 * Each center's zones as a box, [west, south, east, north], for opening the
 * Conditions map on a center without waiting for the zones themselves. Taken
 * from the Avalanche.org map layer and CBAC's own layer (2026-11-17), every
 * ring of every zone, rounded outward to 0.01°. Zones rarely move; nothing
 * re-derives this, so redo it if a center redraws them.
 */
export const CENTER_BOUNDS: Record<string, [number, number, number, number]> = {
  cnfaic: [-149.81, 60.09, -148.78, 61.28],
  hpac: [-149.36, 61.71, -149.13, 61.83],
  vac: [-146.43, 60.96, -145.21, 61.29],
  hac: [-136.88, 59.21, -135.39, 59.9],
  cac: [-145.97, 60.44, -144.75, 60.77],
  earac: [-145.79, 63.12, -145.21, 63.5],
  caac: [-134.98, 58.18, -134.14, 58.77],
  kpac: [-111.79, 35.22, -111.34, 35.49],
  sac: [-120.6, 38.45, -119.75, 39.64],
  esac: [-119.33, 37.11, -118.36, 38.1],
  bac: [-119.66, 38.03, -119.21, 38.5],
  msac: [-122.73, 41.12, -121.86, 41.68],
  caic: [-108.44, 36.99, -104.89, 41.01],
  cbac: [-107.31, 38.76, -106.71, 39.05],
  snfac: [-115.48, 43.29, -113.91, 44.53],
  pac: [-116.35, 44.29, -115.75, 45.39],
  ipac: [-117.02, 47.37, -115.45, 49.01],
  gnfac: [-111.8, 44.47, -109.85, 45.99],
  fac: [-115.03, 47.77, -113.22, 49.01],
  wcmac: [-114.71, 45.65, -113.16, 47.44],
  mwac: [-71.43, 44.14, -71.17, 44.39],
  tac: [-105.63, 36.51, -105.3, 36.71],
  nysac: [-74.37, 43.95, -73.5, 44.5],
  coaa: [-121.92, 43.63, -121.13, 44.53],
  wac: [-118.33, 44.73, -117.02, 45.99],
  soaix: [-122.68, 42, -121.52, 43.72],
  uac: [-113.06, 37.53, -109.05, 42.34],
  nwac: [-123.91, 45.19, -119.82, 49.01],
  btac: [-111.36, 42.4, -109.75, 44.14],
  ewyaix: [-108.01, 41, -105.99, 44.99],
}

// A trip's place as text, for search: the state's name (or what was typed
// for Other) and the center's.
export const placeText = (state: string | null, center?: string | null, other?: string | null): string => {
  const c = avalancheCenter(center)
  return [placeName(state, other), c?.abbr, c?.name].filter(Boolean).join(' ')
}
