// The US avalanche centers, from avalanche.org's list
// (https://avalanche.org/us-avalanche-centers/), less the National Avalanche
// Center, which forecasts nowhere itself. Each state lists its centers with
// the one a new trip starts on first. A state is placed by the center's
// address on that page, so a center that also covers part of a neighbor
// (the Sierra Avalanche Center reaches into Nevada, say) lists only its own.
//
// The backend keeps the same list, as JSON, to check what a trip saves
// (backend/internal/httpapi/avalanche_centers.json); test/avalancheCenters.test.ts
// fails if the two differ.

import { US_STATES, stateName } from './states'

export interface AvalancheCenter {
  id: string
  // As forecasters write it: CAIC, NWAC, ...
  abbr: string
  name: string
  url: string
  states: string[]
}

export const AVALANCHE_CENTERS: AvalancheCenter[] = [
  // Alaska
  { id: 'cnfaic', abbr: 'CNFAIC', name: 'Chugach National Forest Avalanche Center', url: 'https://www.cnfaic.org/', states: ['AK'] },
  { id: 'hpac', abbr: 'HPAC', name: 'Hatcher Pass Avalanche Center', url: 'https://hpavalanche.org/', states: ['AK'] },
  { id: 'aaic', abbr: 'AAIC', name: 'Alaska Avalanche Information Center', url: 'https://alaskasnow.org/', states: ['AK'] },
  // Arizona
  { id: 'kpac', abbr: 'KPAC', name: 'Kachina Peaks Avalanche Center', url: 'https://kachinapeaks.org/', states: ['AZ'] },
  // California
  { id: 'sac', abbr: 'SAC', name: 'Sierra Avalanche Center', url: 'https://www.sierraavalanchecenter.org/', states: ['CA'] },
  { id: 'esac', abbr: 'ESAC', name: 'Eastern Sierra Avalanche Center', url: 'https://www.esavalanche.org/', states: ['CA'] },
  { id: 'bac', abbr: 'BAC', name: 'Bridgeport Avalanche Center', url: 'https://bridgeportavalanchecenter.org/', states: ['CA'] },
  { id: 'msac', abbr: 'MSAC', name: 'Mount Shasta Avalanche Center', url: 'https://www.shastaavalanche.org/', states: ['CA'] },
  // Colorado
  { id: 'caic', abbr: 'CAIC', name: 'Colorado Avalanche Information Center', url: 'https://avalanche.state.co.us/', states: ['CO'] },
  { id: 'cbac', abbr: 'CBAC', name: 'Crested Butte Avalanche Center', url: 'https://cbavalanchecenter.org/', states: ['CO'] },
  // Idaho
  { id: 'snfac', abbr: 'SNFAC', name: 'Sawtooth Avalanche Center', url: 'https://www.sawtoothavalanche.com/', states: ['ID'] },
  { id: 'pac', abbr: 'PAC', name: 'Payette Avalanche Center', url: 'https://payetteavalanche.org/', states: ['ID'] },
  { id: 'ipac', abbr: 'IPAC', name: 'Idaho Panhandle Avalanche Center', url: 'https://www.idahopanhandleavalanche.org/', states: ['ID'] },
  // Montana
  { id: 'gnfac', abbr: 'GNFAC', name: 'Gallatin National Forest Avalanche Center', url: 'https://www.mtavalanche.com/', states: ['MT'] },
  { id: 'fac', abbr: 'FAC', name: 'Flathead Avalanche Center', url: 'https://www.flatheadavalanche.org/', states: ['MT'] },
  { id: 'wcmac', abbr: 'WCMAC', name: 'West Central Montana Avalanche Center', url: 'https://missoulaavalanche.org/', states: ['MT'] },
  // New Hampshire
  { id: 'mwac', abbr: 'MWAC', name: 'Mount Washington Avalanche Center', url: 'https://www.mountwashingtonavalanchecenter.org/', states: ['NH'] },
  // New Mexico
  { id: 'tac', abbr: 'TAC', name: 'Taos Avalanche Center', url: 'https://taosavalanchecenter.org/', states: ['NM'] },
  // Oregon
  { id: 'coac', abbr: 'COAC', name: 'Central Oregon Avalanche Center', url: 'https://www.coavalanche.org/', states: ['OR'] },
  { id: 'wac', abbr: 'WAC', name: 'Wallowa Avalanche Center', url: 'https://www.wallowaavalanchecenter.org/', states: ['OR'] },
  // Utah
  { id: 'uac', abbr: 'UAC', name: 'Utah Avalanche Center', url: 'https://utahavalanchecenter.org/', states: ['UT'] },
  // Washington
  { id: 'nwac', abbr: 'NWAC', name: 'Northwest Avalanche Center', url: 'https://nwac.us/', states: ['WA'] },
  // Wyoming
  { id: 'btac', abbr: 'BTAC', name: 'Bridger-Teton Avalanche Center', url: 'https://jhavalanche.org/', states: ['WY'] },
]

export const centersIn = (state: string): AvalancheCenter[] => AVALANCHE_CENTERS.filter((c) => c.states.includes(state))

// The center a new trip in this state starts on, or null where there's none.
export const defaultCenter = (state: string): string | null => centersIn(state)[0]?.id ?? null

// The states a trip can be planned in: every state with a center, as
// [code, name] in the order of US_STATES.
export const CENTER_STATES: [string, string][] = US_STATES.filter(([code]) => AVALANCHE_CENTERS.some((c) => c.states.includes(code)))

export const avalancheCenter = (id: string | null | undefined): AvalancheCenter | null =>
  id ? (AVALANCHE_CENTERS.find((c) => c.id === id) ?? null) : null

// A trip's place as text, for search: the state's name and the center's.
export const placeText = (state: string | null, center?: string | null): string => {
  const c = avalancheCenter(center)
  return [stateName(state), c?.abbr, c?.name].filter(Boolean).join(' ')
}
