import type { CommunityProblem, TripStatus } from './types'
import type { FieldEntry } from './records'
import { cellsFrom } from './planForm'

// The trips the four test accounts have shared (api/testData.ts turns them
// into database rows, for mock mode and for backend/db/seed/test_data.sql).
// Each sample is placed on the map so it can carry a generated planned route
// and recorded track (api/sampleRoutes.ts, seeded by the sample id).

export interface Sample {
  id: string
  code: string
  // A test account's username (api/testData.ts).
  author: string
  title: string
  state: string
  zone: string
  start_date: string
  end_date: string
  shared_at: string
  status: TripStatus
  party: number
  danger: string
  problems: CommunityProblem[]
  // Not stored: the counts come from the field record. Kept as a note of
  // what each sample's full record would hold.
  records: { obs: number; tests: number; flags: number }
  // Debriefed trips share a lesson learned.
  excerpt: string
  lat: number
  lng: number
  max_elevation_ft: number
}

const ALL = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW']

export const SAMPLES: Sample[] = [
  {
    id: 'c-0218',
    code: 'C-0218',
    author: 'test_kowalski',
    title: 'Jones Pass — Butler Gulch',
    state: 'CO',
    zone: 'Front Range',
    start_date: '2026-11-09',
    end_date: '2026-11-09',
    shared_at: '2026-11-12',
    status: 'debriefed',
    party: 3,
    danger: '3 · Considerable',
    max_elevation_ft: 12100,
    problems: [
      { type: 'Persistent slab', cells: cellsFrom(['NW', 'N', 'NE', 'E'], ['ALP', 'NTL']) },
      { type: 'Wind slab', cells: cellsFrom(['NE', 'E', 'SE'], ['ALP']) },
    ],
    records: { obs: 6, tests: 2, flags: 1 },
    excerpt: 'ECTP 12 on a northeast slope near treeline. The plan hadn’t allowed for that, so we turned around at the bench.',
    lat: 39.79,
    lng: -105.86,
  },
  {
    id: 'c-0215',
    code: 'C-0215',
    author: 'test_whitfield',
    title: 'Cameron Pass — Montgomery Pass',
    state: 'CO',
    zone: 'Front Range',
    start_date: '2026-11-07',
    end_date: '2026-11-07',
    shared_at: '2026-11-10',
    status: 'debriefed',
    party: 2,
    danger: '2 · Moderate',
    max_elevation_ft: 11300,
    problems: [{ type: 'Wind slab', cells: cellsFrom(['N', 'NE', 'E'], ['ALP']) }],
    records: { obs: 4, tests: 1, flags: 1 },
    excerpt: 'Shooting cracks on the ridge were the only sign all day. Worth logging even when nothing else shows up.',
    lat: 40.55,
    lng: -105.88,
  },
  {
    id: 'c-0211',
    code: 'C-0211',
    author: 'test_okafor',
    title: 'Little Cottonwood — Grizzly Gulch',
    state: 'UT',
    zone: 'Salt Lake',
    start_date: '2026-11-06',
    end_date: '2026-11-06',
    shared_at: '2026-11-09',
    status: 'debriefed',
    party: 4,
    danger: '3 · Considerable',
    max_elevation_ft: 10400,
    problems: [
      { type: 'Storm slab', cells: cellsFrom(ALL, ['ALP', 'NTL']) },
      { type: 'Persistent slab', cells: cellsFrom(['NW', 'N', 'NE'], ['NTL']) },
    ],
    records: { obs: 5, tests: 3, flags: 0 },
    excerpt: 'Four of us made it hard to keep spacing on the skin track. Next time, agree on regroup spots before the first slope.',
    lat: 40.59,
    lng: -111.6,
  },
  {
    id: 'c-0209',
    code: 'C-0209',
    author: 'test_lindqvist',
    title: 'Mount Baker — Table Mountain',
    state: 'WA',
    zone: 'West Slopes North',
    start_date: '2026-11-05',
    end_date: '2026-11-05',
    shared_at: '2026-11-08',
    status: 'debriefed',
    party: 3,
    danger: '2 · Moderate',
    max_elevation_ft: 5700,
    problems: [
      { type: 'Storm slab', cells: cellsFrom(['W', 'NW', 'N'], ['ALP']) },
      { type: 'Wet loose', cells: cellsFrom(['SE', 'S', 'SW'], ['BTL', 'NTL']) },
    ],
    records: { obs: 3, tests: 1, flags: 0 },
    excerpt: 'Sun hit the south faces by eleven. We should have set the turnaround by the clock, not by the summit.',
    lat: 48.86,
    lng: -121.68,
  },
  {
    id: 'c-0204',
    code: 'C-0204',
    author: 'test_okafor',
    title: 'Teton Pass — Mount Glory',
    state: 'WY',
    zone: 'Tetons',
    start_date: '2026-11-02',
    end_date: '2026-11-02',
    shared_at: '2026-11-04',
    status: 'debriefed',
    party: 2,
    danger: '2 · Moderate',
    max_elevation_ft: 10086,
    problems: [{ type: 'Persistent slab', cells: cellsFrom(['N', 'NE', 'E'], ['ALP', 'NTL']) }],
    records: { obs: 2, tests: 2, flags: 0 },
    excerpt: 'Two stable tests made it easy to stop asking questions. The reflection is a reminder to keep the loop going all day.',
    lat: 43.5,
    lng: -110.95,
  },
  {
    id: 'c-0201',
    code: 'C-0201',
    author: 'test_lindqvist',
    title: 'Bridger Range — Saddle Peak',
    state: 'MT',
    zone: 'Bridger Range',
    start_date: '2026-11-22',
    end_date: '2026-11-22',
    shared_at: '2026-11-13',
    status: 'planning',
    party: 5,
    danger: 'Not yet issued',
    max_elevation_ft: 9159,
    problems: [{ type: 'Wind slab', cells: cellsFrom(['NE', 'E', 'SE'], ['ALP', 'NTL']) }],
    records: { obs: 0, tests: 0, flags: 0 },
    excerpt: 'The east ridge if the wind loading stays light. Bail plan is the low-angle trees off the saddle.',
    lat: 45.78,
    lng: -110.93,
  },
  {
    id: 'c-0198',
    code: 'C-0198',
    author: 'test_lindqvist',
    title: 'Snoqualmie Pass — Kendall Peak',
    state: 'WA',
    zone: 'Snoqualmie Pass',
    start_date: '2026-11-10',
    end_date: '2026-11-10',
    shared_at: '2026-11-11',
    status: 'active',
    party: 2,
    danger: '3 · Considerable',
    max_elevation_ft: 5784,
    problems: [{ type: 'Storm slab', cells: cellsFrom(ALL, ['ALP', 'NTL']) }],
    records: { obs: 4, tests: 1, flags: 2 },
    excerpt: 'Field record written up. Reflection still to come.',
    lat: 47.43,
    lng: -121.41,
  },
  {
    id: 'c-0193',
    code: 'C-0193',
    author: 'test_kowalski',
    title: 'Red Mountain Pass — McMillan Peak',
    state: 'CO',
    zone: 'Northern San Juan',
    start_date: '2026-10-31',
    end_date: '2026-11-01',
    shared_at: '2026-11-03',
    status: 'debriefed',
    party: 3,
    danger: '2 · Moderate',
    max_elevation_ft: 12804,
    problems: [
      { type: 'Wind slab', cells: cellsFrom(['N', 'NE', 'E', 'SE'], ['ALP']) },
      { type: 'Persistent slab', cells: cellsFrom(['NW', 'N', 'NE'], ['ALP', 'NTL']) },
      { type: 'Cornice', cells: cellsFrom(['NE', 'E'], ['ALP']) },
    ],
    records: { obs: 7, tests: 3, flags: 1 },
    excerpt: 'The early-season snowpack was thinner than the forecast suggested near rocks. We probed before every transition.',
    lat: 37.9,
    lng: -107.71,
  },
]

// What each sample author shared from their field record. Codes match the
// waypoints on their recorded tracks (api/sampleRoutes.ts).
export const RECORDS: Record<string, FieldEntry[]> = {
  'c-0218': [
    {
      id: 'c-0218-obs-1',
      kind: 'observation',
      code: 'OBS-01',
      at: '2026-11-09T14:55:00Z',
      badges: [{ label: 'Weather' }],
      title: 'Clear and cold, NW wind moving snow off the ridge',
      where: 'Butler Gulch trailhead, 10,400 ft',
    },
    {
      id: 'c-0218-obs-2',
      kind: 'observation',
      code: 'OBS-02',
      at: '2026-11-09T16:10:00Z',
      badges: [{ label: 'Red flag', tone: 'flag' }],
      title: 'Whumpf on the approach, below the mine ruins',
      where: 'Skin track, NE aspect, 11,050 ft',
      why: 'Collapsing means the buried facets are reactive. It matched the persistent slab problem.',
    },
    {
      id: 'c-0218-pit-1',
      kind: 'profile',
      code: 'PIT-01',
      at: '2026-11-09T16:45:00Z',
      badges: [{ label: 'Snow profile' }],
      title: 'ECTP 12 on facets above the October crust',
      where: 'Test slope below the bench, 11,300 ft',
      facts: [
        { label: 'Aspect', value: 'NE' },
        { label: 'Slope', value: '31°' },
        { label: 'Snow depth', value: '74 cm' },
      ],
      why: 'Propagation at moderate force. The plan hadn’t allowed for this slope near treeline.',
      profile: {
        version: 1,
        snow_depth_cm: 74,
        layers: [
          { top: 0, bottom: 18, hardness: 'F', grain_form: 'PPgp', grain_size_mm: 1, wetness: 'D', comment: 'Storm snow' },
          { top: 18, bottom: 42, hardness: '4F', grain_form: 'RGwp', grain_size_mm: 0.5, wetness: 'D', comment: 'Wind-packed slab' },
          { top: 42, bottom: 47, hardness: 'F', grain_form: 'FCso', grain_size_mm: 2, wetness: 'D', comment: 'Failed in the ECT', concern: true },
          { top: 47, bottom: 50, hardness: 'K', grain_form: 'MFcr', comment: 'October crust' },
          { top: 50, bottom: 74, hardness: '1F', grain_form: 'DHcp', grain_size_mm: 3, wetness: 'D' },
        ],
      },
    },
    {
      id: 'c-0218-note-1',
      kind: 'note',
      code: 'NOTE-01',
      at: '2026-11-09T17:05:00Z',
      badges: [{ label: 'Plan change' }],
      title: 'Turned around at the bench',
      body: 'Skied our skin track back down instead of the planned line off the ridge.',
    },
  ],
  'c-0215': [
    {
      id: 'c-0215-obs-1',
      kind: 'observation',
      code: 'OBS-01',
      at: '2026-11-07T15:40:00Z',
      badges: [{ label: 'Weather' }],
      title: 'Strong W wind, plumes off the Nokhu Crags',
      where: 'Montgomery Pass trail, 10,500 ft',
    },
    {
      id: 'c-0215-test-1',
      kind: 'test',
      code: 'TEST-01',
      at: '2026-11-07T16:30:00Z',
      badges: [{ label: 'Compression test' }],
      title: 'CT 21 Q2, down 30 cm',
      where: 'Below the pass, N aspect',
      facts: [
        { label: 'Aspect', value: 'N' },
        { label: 'Slope', value: '28°' },
      ],
    },
    {
      id: 'c-0215-obs-2',
      kind: 'observation',
      code: 'OBS-02',
      at: '2026-11-07T17:00:00Z',
      badges: [{ label: 'Avalanche' }],
      title: 'Small natural wind slab, D1, on an east gully',
      where: 'Seen from the pass',
    },
    {
      id: 'c-0215-obs-3',
      kind: 'observation',
      code: 'OBS-03',
      at: '2026-11-07T17:25:00Z',
      badges: [{ label: 'Red flag', tone: 'flag' }],
      title: 'Shooting cracks on the ridge',
      where: 'Ridge crest, NE side, 11,250 ft',
      why: 'The only sign all day, but it matched the forecast wind slab. We stayed off loaded slopes.',
    },
  ],
  'c-0211': [
    {
      id: 'c-0211-obs-1',
      kind: 'observation',
      code: 'OBS-01',
      at: '2026-11-06T14:30:00Z',
      badges: [{ label: 'Weather' }],
      title: '30 cm of new snow overnight, light wind',
      where: 'Grizzly Gulch trailhead',
    },
    {
      id: 'c-0211-pit-1',
      kind: 'profile',
      code: 'PIT-01',
      at: '2026-11-06T16:20:00Z',
      badges: [{ label: 'Snow profile' }],
      title: 'ECTN 18 in the storm snow',
      where: 'Low-angle bench, N aspect, 9,800 ft',
      facts: [
        { label: 'Aspect', value: 'N' },
        { label: 'Slope', value: '24°' },
        { label: 'Snow depth', value: '96 cm' },
      ],
      profile: {
        version: 1,
        snow_depth_cm: 96,
        layers: [
          { top: 0, bottom: 30, hardness: 'F', grain_form: 'PPdc', grain_size_mm: 1, wetness: 'D', comment: 'Overnight storm snow' },
          { top: 30, bottom: 34, hardness: '4F', grain_form: 'DFdc', grain_size_mm: 1, wetness: 'D', concern: true, comment: 'Density change' },
          { top: 34, bottom: 70, hardness: '1F', grain_form: 'RGsr', grain_size_mm: 0.5, wetness: 'D' },
          { top: 70, bottom: 96, hardness: 'P', grain_form: 'RGlr', grain_size_mm: 1, wetness: 'D' },
        ],
      },
    },
  ],
}
