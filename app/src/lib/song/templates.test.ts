import { describe, expect, it } from 'vitest'
import { BLANK_TEMPLATE_NAME, TEMPLATES, createBlankSong, loadTemplate, templateName } from './templates'
import { createDemoSong, songFromNotes } from './song'
import { serializeSong } from './songFile'

describe('templates', () => {
  it('finds the template files, Blank first', () => {
    expect(TEMPLATES.map((t) => t.name)).toEqual([BLANK_TEMPLATE_NAME, 'Demo'])
  })

  it('has only valid song files', () => {
    for (const template of TEMPLATES) {
      expect(() => loadTemplate(template), template.name).not.toThrow()
    }
  })

  it('makes Blank one track with one empty pattern, ready to add notes to', () => {
    const timing = { bpm: 120, ppq: 96, beatsPerBar: 4, bars: 16 }
    expect(serializeSong(createBlankSong())).toBe(serializeSong(songFromNotes(timing, [])))
  })

  it('keeps the Demo template the same as the built-in demo song', () => {
    const demo = TEMPLATES.find((t) => t.name === 'Demo')!
    expect(serializeSong(loadTemplate(demo))).toBe(serializeSong(createDemoSong()))
  })

  it('gives each load fresh IDs', () => {
    const demo = TEMPLATES.find((t) => t.name === 'Demo')!
    const a = loadTemplate(demo)
    const b = loadTemplate(demo)
    expect(a.patterns[0].id).not.toBe(b.patterns[0].id)
  })

  it('names templates after their files', () => {
    expect(templateName('../../templates/demo.litedaw.json')).toBe('Demo')
    expect(templateName('templates/lo-fi_beat.litedaw.json')).toBe('Lo fi beat')
  })
})
