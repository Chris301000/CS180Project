// Runs on a background thread, so the page doesn't freeze while a song is encoded.

import type { RenderedAudio } from '../audio/render'
import type { Mp3Result } from './mp3'
import { encode } from './mp3Encoder'

self.onmessage = async (e: MessageEvent<RenderedAudio>) => {
  let result: Mp3Result
  try {
    result = { blob: await encode(e.data) }
  } catch (err) {
    result = { error: err instanceof Error ? err.message : String(err) }
  }
  self.postMessage(result)
}
