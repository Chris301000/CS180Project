import { describe, expect, it } from 'vitest'
import { fitGain } from './fitGain'
import { encodeWav } from './wav'

const text = (view: DataView, at: number, length: number) =>
  String.fromCharCode(...new Uint8Array(view.buffer, at, length))
const samples = (view: DataView) =>
  Array.from({ length: (view.byteLength - 44) / 2 }, (_, i) => view.getInt16(44 + i * 2, true))
const encode = (...channels: number[][]) =>
  new DataView(encodeWav({ sampleRate: 44100, channels: channels.map((c) => new Float32Array(c)) }))

describe('encodeWav', () => {
  it('writes a 16-bit stereo header', () => {
    const view = encode([0, 0, 0], [0, 0, 0])
    expect(text(view, 0, 4)).toBe('RIFF')
    expect(view.getUint32(4, true)).toBe(view.byteLength - 8)
    expect(text(view, 8, 8)).toBe('WAVEfmt ')
    expect(view.getUint32(16, true)).toBe(16)
    expect(view.getUint16(20, true)).toBe(1)
    expect(view.getUint16(22, true)).toBe(2)
    expect(view.getUint32(24, true)).toBe(44100)
    expect(view.getUint32(28, true)).toBe(44100 * 4)
    expect(view.getUint16(32, true)).toBe(4)
    expect(view.getUint16(34, true)).toBe(16)
    expect(text(view, 36, 4)).toBe('data')
    expect(view.getUint32(40, true)).toBe(12)
    expect(view.byteLength).toBe(44 + 12)
  })

  it('writes left and right in turn, over the whole 16-bit range', () => {
    expect(samples(encode([0, 1, -1], [0.5, -0.5, 0]))).toEqual([0, 16384, 32767, -16383, -32767, 0])
  })

  it('turns everything down together when it is too loud, instead of wrapping or clipping', () => {
    expect(samples(encode([2, 1], [-2, 0]))).toEqual([32767, -32767, 16384, 0])
  })

  it('writes just a header for no audio', () => {
    expect(encode([], []).byteLength).toBe(44)
  })
})

describe('fitGain', () => {
  it('leaves sound that already fits alone', () => {
    expect(fitGain([new Float32Array([0.2, -0.5])])).toBe(1)
    expect(fitGain([new Float32Array([1, -1])])).toBe(1)
    expect(fitGain([new Float32Array([0, 0])])).toBe(1)
  })
})
