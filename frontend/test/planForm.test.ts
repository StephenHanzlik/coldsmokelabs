import { describe, expect, it } from 'vitest'
import { dangerLabel, dangerName, dangerRank, emptyPlanningForm, normalizePlanningForm, planProgress } from '../src/api/planForm'
import { personalTestTrips } from '../src/api/personalTestData'

// A draft saved before the form was simplified: members with phone numbers
// and emergency contacts, and the three checklists.
const legacyDraft = {
  date: '2026-11-22',
  group: [
    { name: 'Sam', contact: '555-0132', emergency_contact: 'Alex · 555-0177' },
    { name: 'Jordan', contact: '555-0148', emergency_contact: 'Riley · 555-0109' },
  ],
  group_checks: {
    goals: { checked: true, notes: 'Ridge if it’s good' },
    skills: { checked: true, notes: '' },
    health: { checked: false, notes: 'Sam’s knee' },
  },
  step_c_checks: { route_recorded: true },
  gear: {
    first_aid: { checked: true, carried_by: 'Sam' },
    navigation: { checked: true, carried_by: '' },
  },
  route: 'Current Creek to the second bench.',
  itinerary_shared_with: 'Pat, back by 4 p.m.',
}

describe('Plan drafts', () => {
  it('drops phone numbers and emergency contacts from older drafts', () => {
    const form = normalizePlanningForm(legacyDraft)
    expect(form.group).toEqual([{ name: 'Sam' }, { name: 'Jordan' }])
    expect(JSON.stringify(form)).not.toMatch(/555-|contact/)
  })

  it('drops the old checklists but keeps their notes', () => {
    const form = normalizePlanningForm(legacyDraft)
    for (const dropped of ['group_checks', 'step_c_checks', 'gear']) expect(form).not.toHaveProperty(dropped)
    expect(form.group_notes).toBe('Goals: Ridge if it’s good\nHealth: Sam’s knee')
    expect(form.gear_notes).toBe('First aid kit: Sam')
    expect(form.route).toBe(legacyDraft.route)
    expect(form.itinerary_shared_with).toBe(legacyDraft.itinerary_shared_with)
  })

  it('carries over fields it doesn’t know, so a field added elsewhere survives', () => {
    const form = normalizePlanningForm({ ...legacyDraft, forecast_danger: 3 }) as unknown as Record<string, unknown>
    expect(form.forecast_danger).toBe(3)
  })

  it('keeps notes already written in the new fields', () => {
    const form = normalizePlanningForm({ ...legacyDraft, group_notes: 'Easy pace', gear_notes: 'Sam: first aid' })
    expect(form.group_notes).toBe('Easy pace')
    expect(form.gear_notes).toBe('Sam: first aid')
  })

  it('moves an older draft’s terrain mindset to the reworded exposure levels', () => {
    const levels = { keep_it_simple: 'avoid', limit_exposure: 'limited', step_it_out_cautiously: 'committing' }
    for (const [old, now] of Object.entries(levels)) {
      const form = normalizePlanningForm({ ...legacyDraft, terrain_mindset: old })
      expect(form.terrain_exposure).toBe(now)
      expect(form).not.toHaveProperty('terrain_mindset')
    }
    expect(normalizePlanningForm({ ...legacyDraft, terrain_mindset: 'something_else' }).terrain_exposure).toBe('')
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

describe('forecast danger text', () => {
  it('names the rating without its number', () => {
    expect(dangerLabel(3)).toBe('Considerable')
    expect(dangerLabel(null)).toBe('')
  })

  it('reads shares saved with the number the same as new ones', () => {
    expect(dangerName('3 · Considerable')).toBe('Considerable')
    expect(dangerName('Considerable')).toBe('Considerable')
    expect(dangerName('')).toBe('')
    expect(dangerRank('3 · Considerable')).toBe(3)
    expect(dangerRank('Considerable')).toBe(3)
    expect(dangerRank('Extreme')).toBe(5)
    expect(dangerRank('Not yet issued')).toBe(0)
    expect(dangerRank('')).toBe(0)
  })
})
