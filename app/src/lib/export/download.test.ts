import { describe, expect, it } from 'vitest'
import { safeFileName } from './download'

describe('safeFileName', () => {
  it('keeps ordinary names', () => {
    expect(safeFileName('Slow jam (v2)')).toBe('Slow jam (v2)')
    expect(safeFileName('Canción 夜')).toBe('Canción 夜')
  })

  it("takes out what isn't allowed in file names", () => {
    expect(safeFileName('a/b\\c:d*e?f"g<h>i|j')).toBe('abcdefghij')
    expect(safeFileName('../../secret')).toBe('secret')
    expect(safeFileName(' My beat. ')).toBe('My beat')
  })

  it('falls back when nothing is left', () => {
    expect(safeFileName('  ')).toBe('song')
    expect(safeFileName('???')).toBe('song')
  })
})
