import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { NotAPitError, readSnowPilot } from '../src/api/snowpilotImport'
import { toSavedProfile } from '../src/api/snowProfile'
import { readXml } from '../src/api/xmlRead'

// A real pit (Lower Snodgrass, Feb 19 2025) as SnowPilot exports it, with the
// observer's name and contact details taken out.
const fixture = (name: string) => readFileSync(new URL(`./fixtures/${name}`, import.meta.url), 'utf8')
const CAAML = fixture('snowpilot-lower-snodgrass.caaml')
const XML = fixture('snowpilot-lower-snodgrass.xml')

describe('readXml', () => {
  it('drops prefixes, decodes entities, and keeps CDATA', () => {
    const root = readXml('<?xml version="1.0"?><!-- c --><a:r x="1 &lt; 2" b:y=\'&#65;\'><a:c>t &amp; u</a:c><d/><e><![CDATA[<raw>]]></e></a:r>')
    expect(root.name).toBe('r')
    expect(root.attrs).toEqual({ x: '1 < 2', y: 'A' })
    expect(root.children.map((c) => c.name)).toEqual(['c', 'd', 'e'])
    expect(root.children[0].text).toBe('t & u')
    expect(root.children[2].text).toBe('<raw>')
  })

  it('refuses malformed XML', () => {
    expect(() => readXml('<a><b></a>')).toThrow()
    expect(() => readXml('<a>')).toThrow()
    expect(() => readXml('not xml')).toThrow()
  })
})

describe('readSnowPilot', () => {
  it('reads the CAAML export', () => {
    const pit = readSnowPilot(CAAML)
    expect(pit.format).toBe('CAAML')
    expect(pit.name).toBe('Lower Snodgrass')
    expect(pit.recordedAt).toBe('2025-02-19T10:00')
    const { draft } = pit
    expect(draft).toMatchObject({ aspect: 'NE', slope: '17', elevFt: '9459', snowDepth: '160', place: { lat: 38.94678, lon: -106.99116 } })
    expect(draft.notes.split('\n')[0]).toBe('Lower Snodgrass')
    expect(draft.notes).toContain('remotely triggered a slide')
    expect(toSavedProfile(draft.layers, 160).layers).toEqual([
      { top: 0, bottom: 65, hardness: 'F', grain_form: 'PP', comment: 'Storm snow 2/14 cycle. Hardness F to 4F' },
      { top: 65, bottom: 66, hardness: 'K', grain_form: 'MFcr' },
      { top: 66, bottom: 71, hardness: 'F-', grain_form: 'FC', comment: 'Weak facets', concern: true },
      { top: 71, bottom: 130, hardness: 'F+', grain_form: 'FC', comment: 'Stronger facets' },
      { top: 130, bottom: 160, hardness: 'F+', comment: 'Weaker facets. Hardness F+ to F-' },
    ])
    expect(draft.tests).toEqual([
      { test_type: 'compression_test', result: 'CTV Q1', notes: 'Failed at 94 cm above the ground.' },
      { test_type: 'extended_column_test', result: 'ECTP 30', notes: 'Failed at 94 cm above the ground.' },
    ])
    expect(pit.changes).toHaveLength(1)
  })

  it('reads the SnowPilot XML export to the same pit', () => {
    const xml = readSnowPilot(XML)
    const caaml = readSnowPilot(CAAML)
    expect(xml.format).toBe('SnowPilot XML')
    // The XML keeps the elevation in feet, as entered; the CAAML rounds it to metres.
    expect(xml.draft.elevFt).toBe('9458')
    const strip = (p: typeof xml) => ({ ...p.draft, elevFt: '', layers: toSavedProfile(p.draft.layers, 160).layers.map(({ comment, ...l }) => l) })
    expect(strip(xml)).toEqual(strip(caaml))
    // The XML has no layer comments, so only the ranges are noted.
    expect(toSavedProfile(xml.draft.layers, 160).layers[0].comment).toBe('Hardness F to 4F')
  })

  it('reads a second pit the way SnowPilot draws it', () => {
    // Upper Perfect Trees, Feb 21: SnowPilot's own chart shows these layers,
    // measured up from the ground, with the crust marked as the concern.
    const pit = readSnowPilot(fixture('snowpilot-upper-perfect-trees.xml'))
    expect(pit.draft).toMatchObject({ aspect: 'E', slope: '15', elevFt: '11551', snowDepth: '150', tests: [] })
    expect(toSavedProfile(pit.draft.layers, 150).layers).toEqual([
      { top: 0, bottom: 20, hardness: 'F', grain_form: 'PP' },
      { top: 20, bottom: 21, hardness: 'K-', grain_form: 'MFcr', concern: true },
      { top: 21, bottom: 55, hardness: '4F-', grain_form: 'DFdc' },
      { top: 55, bottom: 65, hardness: '1F-', grain_form: 'DFdc' },
      { top: 65, bottom: 150, hardness: 'F', grain_form: 'FC' },
    ])
    expect(pit.changes).toEqual([])
  })

  it('never reads the observer from the XML', () => {
    const withUser = XML.replace('<Location', '<User first="Pat" last="Doe" phone="555-0100" email="pat@example.com"/>\n  <Location')
    expect(JSON.stringify(readSnowPilot(withUser))).not.toMatch(/Pat|555-0100|example\.com/)
  })

  it('reads a bottom-up CAAML profile from the ground', () => {
    const up = CAAML.replace('dir="top down"', 'dir="bottom up"')
      .replace(/<caaml:stratProfile>[\s\S]*<\/caaml:stratProfile>/, `<caaml:stratProfile>
        <caaml:Layer><caaml:depthTop uom="cm">160</caaml:depthTop><caaml:thickness uom="cm">60</caaml:thickness><caaml:hardness>4F</caaml:hardness></caaml:Layer>
        <caaml:Layer><caaml:depthTop uom="cm">100</caaml:depthTop><caaml:thickness uom="cm">100</caaml:thickness><caaml:hardness>1F-P</caaml:hardness><caaml:wetness>M</caaml:wetness></caaml:Layer>
      </caaml:stratProfile>`)
    const pit = readSnowPilot(up)
    expect(toSavedProfile(pit.draft.layers, 160).layers).toEqual([
      { top: 0, bottom: 60, hardness: '4F' },
      { top: 60, bottom: 160, hardness: '1F', wetness: 'M', comment: 'Hardness 1F to P' },
    ])
  })

  it('says what is wrong with a file that is not a pit', () => {
    expect(() => readSnowPilot('<gpx></gpx>')).toThrow(NotAPitError)
    expect(() => readSnowPilot('{"type":"FeatureCollection"}')).toThrow(NotAPitError)
    expect(() => readSnowPilot(CAAML.replace(/<caaml:stratProfile>[\s\S]*<\/caaml:stratProfile>/, ''))).toThrow('no layers')
  })
})
