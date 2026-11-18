import { dangerLabel, describedProblems, namedMembers } from './planForm'
import { loadPlanDraft } from './planStore'
import type { ShareSummary } from './types'

// What a shared trip carries beyond its routes and field record, built from
// the Plan draft and the reflection: the forecast danger, the avalanche
// problems, the party's size (never names), and the lesson learned. Where the
// trip is comes from the trip itself. The limits match trip_shares' checks.
export function shareSummary(tripId: string, lessonsLearned: string | null | undefined): ShareSummary {
  const { form } = loadPlanDraft(tripId)
  const party = namedMembers(form).length
  return {
    danger: dangerLabel(form.forecast_danger),
    party: party > 0 ? Math.min(party, 50) : null,
    problems: describedProblems(form)
      .slice(0, 20)
      .map((p) => ({ type: p.problem_type.trim().slice(0, 60), cells: p.cells.slice(0, 24) })),
    excerpt: [...(lessonsLearned ?? '').trim()].slice(0, 2000).join(''),
  }
}
