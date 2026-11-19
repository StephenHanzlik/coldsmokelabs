import { describe, expect, it } from 'vitest'
import { dangerLabel, emptyPlanningForm, normalizePlanningForm, planProgress } from '../src/api/planForm'
import { personalTestTrips } from '../src/api/personalTestData'

describe('Plan drafts', () => {
  it('keeps only names for the group', () => {
    const form = normalizePlanningForm({ group: [{ name: 'Sam', phone: '555-0132' }, { name: 7 }, null] })
    expect(form.group).toEqual([{ name: 'Sam' }, { name: '' }, { name: '' }])
  })

  it('carries over fields it doesn’t know, so a field added elsewhere survives', () => {
    const form = normalizePlanningForm({ route: 'Current Creek', added_later: 'x' }) as unknown as Record<string, unknown>
    expect(form.route).toBe('Current Creek')
    expect(form.added_later).toBe('x')
  })

  it('drops values of the wrong shape', () => {
    const form = normalizePlanningForm({ forecast_danger: 9, terrain_exposure: 'something_else', turnaround_at: [1], avalanche_problems: [{ cells: 'N:ALP' }] })
    expect(form.forecast_danger).toBeNull()
    expect(form.terrain_exposure).toBe('')
    expect(form.turnaround_at).toBeNull()
    expect(form.avalanche_problems[0].cells).toEqual([])
  })

  it('loads a current draft unchanged', () => {
    for (const trip of personalTestTrips()) {
      expect(normalizePlanningForm(trip.plan!.form)).toEqual(trip.plan!.form)
    }
  })

  it('counts only the prompts that matter, not the optional notes', () => {
    expect(planProgress(emptyPlanningForm())).toEqual({ done: 0, total: 12 })
    const done = personalTestTrips().find((t) => t.status === 'plan')!.plan!.form
    expect(planProgress(done)).toEqual({ done: 12, total: 12 })
  })
})

describe('forecast danger', () => {
  it('names the rating without its number', () => {
    expect(dangerLabel(3)).toBe('Considerable')
    expect(dangerLabel(null)).toBe('')
  })
})
