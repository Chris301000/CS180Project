// Writes audio samples as a WAV file: a 44-byte header, then every sample as
// a 16-bit whole number, left and right taking turns.

import type { RenderedAudio } from '../audio/render'
import { fitGain } from './fitGain'

const HEADER_BYTES = 44
const BYTES_PER_SAMPLE = 2
/** The largest 16-bit sample. */
const MAX_SAMPLE = 32767

export function encodeWav({ sampleRate, channels }: RenderedAudio): ArrayBuffer {
  const count = channels.length
  const length = channels[0]?.length ?? 0
  const dataBytes = length * count * BYTES_PER_SAMPLE
  const buffer = new ArrayBuffer(HEADER_BYTES + dataBytes)
  const view = new DataView(buffer)
  const text = (offset: number, value: string) => {
    for (let i = 0; i < value.length; i++) view.setUint8(offset + i, value.charCodeAt(i))
  }

  // Numbers in a WAV are little-endian (the `true`s).
  text(0, 'RIFF')
  view.setUint32(4, 36 + dataBytes, true) // Bytes after this field.
  text(8, 'WAVEfmt ')
  view.setUint32(16, 16, true) // Bytes in this format section.
  view.setUint16(20, 1, true) // 1 is uncompressed.
  view.setUint16(22, count, true)
  view.setUint32(24, sampleRate, true)
  view.setUint32(28, sampleRate * count * BYTES_PER_SAMPLE, true) // Bytes per second.
  view.setUint16(32, count * BYTES_PER_SAMPLE, true) // Bytes per moment in time.
  view.setUint16(34, BYTES_PER_SAMPLE * 8, true)
  text(36, 'data')
  view.setUint32(40, dataBytes, true)

  const scale = fitGain(channels) * MAX_SAMPLE
  let offset = HEADER_BYTES
  for (let i = 0; i < length; i++) {
    for (const channel of channels) {
      view.setInt16(offset, Math.round(channel[i] * scale), true)
      offset += BYTES_PER_SAMPLE
    }
  }
  return buffer
}
