import { buildFieldRecord } from './records'
import type { CommunityTrip, CommunityTripRow } from './types'

// A Community row from the API, with its field record built and counted the
// same way as your own trips' (api/records.ts).
export function fromCommunityRow(row: CommunityTripRow): CommunityTrip {
  const { observations, snow_tests, ...rest } = row
  const record = buildFieldRecord(observations ?? [], snow_tests ?? [])
  return {
    ...rest,
    problems: rest.problems ?? [],
    records: {
      obs: record.filter((e) => e.kind === 'observation').length,
      tests: record.filter((e) => e.kind === 'test' || e.kind === 'profile').length,
      flags: record.filter((e) => e.badges.some((b) => b.tone === 'flag')).length,
    },
    field_record: record,
  }
}

// Where a username's public profile lives.
export const profileHref = (username: string) => `#/u/${encodeURIComponent(username)}`
