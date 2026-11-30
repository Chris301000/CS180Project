// The MP3 encoding itself, with LAME compiled to WebAssembly. This is slow
// work, so it runs in a worker (mp3.worker.ts); use encodeMp3 from mp3.ts.

import { createMp3Encoder } from 'wasm-media-encoders'
import type { RenderedAudio } from '../audio/render'
import { fitGain } from './fitGain'

/** Kilobits per second. */
export const MP3_BITRATE = 192
/** Samples encoded at a time, so there's never a second copy of the whole song. */
const CHUNK = 65536

export async function encode({ sampleRate, channels }: RenderedAudio): Promise<Blob> {
  const encoder = await createMp3Encoder()
  encoder.configure({
    sampleRate: sampleRate as 44100,
    channels: channels.length as 1 | 2,
    bitrate: MP3_BITRATE,
  })

  const gain = fitGain(channels)
  const length = channels[0]?.length ?? 0
  const parts: Uint8Array<ArrayBuffer>[] = []
  for (let at = 0; at < length; at += CHUNK) {
    const chunk = channels.map((c) => c.subarray(at, at + CHUNK).map((sample) => sample * gain))
    // The encoder reuses its output's memory, so each part has to be copied.
    parts.push(new Uint8Array(encoder.encode(chunk)))
  }
  parts.push(new Uint8Array(encoder.finalize()))
  return new Blob(parts, { type: 'audio/mpeg' })
}
