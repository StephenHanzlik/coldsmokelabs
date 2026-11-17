// Dates arrive as YYYY-MM-DD. Parse as local time so they don't shift a day.
export function formatDate(d: string | null): string {
  if (!d) return '—'
  const [y, m, day] = d.split('-').map(Number)
  return new Date(y, m - 1, day).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' })
}

// A trip's day, with its start time when there is one: "Nov 21, 2026 · 06:30".
// Each trip is one day, so trips.end_date is never shown.
export function formatTripDay(date: string | null, time?: string | null): string {
  if (!date) return 'No date set'
  return time ? `${formatDate(date)} · ${time}` : formatDate(date)
}
