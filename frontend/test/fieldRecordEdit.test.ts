import { describe, expect, it } from 'vitest'
import { feetToMetres, isoToLocalInput, localInputToIso, metresToFeetInput } from '../src/api/records'
import { appendLayer, layersFromSaved, patchLayer, toSavedProfile } from '../src/api/snowProfile'

// Editing an entry loads what was saved back into the Tour form, and saving
// writes it again: each value has to come back as it was entered.
describe('Editing a field record entry', () => {
  it('reads a stored time back onto the form’s clock', () => {
    for (const local of ['2026-02-20T09:05', '2026-11-28T23:59', '2027-01-01T00:00']) {
      expect(isoToLocalInput(localInputToIso(local)!)).toBe(local)
    }
  })

  it('keeps whole feet through metres', () => {
    for (const ft of ['3000', '11250', '9843', '1']) {
      expect(metresToFeetInput(feetToMetres(ft))).toBe(ft)
    }
    expect(metresToFeetInput(null)).toBe('')
  })

  it('reads a saved profile back into layers that save the same', () => {
    let layers = appendLayer([], 80)
    layers = appendLayer(layers, 80, { bottom: 36, hardness: '1F' })
    layers = appendLayer(layers, 80, { bottom: 40, hardness: 'F+' })
    layers = patchLayer(layers, layers[1].id, { grain_form: 'RGwp', grain_size_mm: '0.5', wetness: 'D', comment: 'Wind slab' })
    layers = patchLayer(layers, layers[2].id, { grain_form: 'FCso', concern: true })
    const saved = toSavedProfile(layers, 80)
    expect(toSavedProfile(layersFromSaved(saved.layers), 80)).toEqual(saved)
  })
})
