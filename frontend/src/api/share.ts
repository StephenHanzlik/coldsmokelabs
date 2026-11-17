import { describedProblems, namedMembers } from './planForm'
import { loadPlanDraft } from './planStore'
import type { ShareSummary } from './types'

// What a shared trip carries beyond its routes and field record, built from
// the Plan draft and the reflection: the avalanche problems, the party's size
// (never names), and the lesson learned. Zone and forecast danger aren't on
// the Plan form, so they stay blank. The limits match trip_shares' checks.
export function shareSummary(tripId: string, lessonsLearned: string | null | undefined): ShareSummary {
  const { form } = loadPlanDraft(tripId)
  const party = namedMembers(form).length
  return {
    zone: '',
    danger: '',
    party: party > 0 ? Math.min(party, 50) : null,
    problems: describedProblems(form)
      .slice(0, 20)
      .map((p) => ({ type: p.problem_type.trim().slice(0, 60), cells: p.cells.slice(0, 24) })),
    excerpt: [...(lessonsLearned ?? '').trim()].slice(0, 2000).join(''),
  }
}
