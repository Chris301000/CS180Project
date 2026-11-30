// Makes an MP3 on a background thread. The encoder is only downloaded when
// this is first used, as it's part of the worker.

import type { RenderedAudio } from '../audio/render'

/** Aborting `signal` stops the encoding. The promise then rejects. */
export type Mp3Maker = (audio: RenderedAudio, signal: AbortSignal) => Promise<Blob>

/** What the worker sends back. */
export type Mp3Result = { blob: Blob } | { error: string }

const startWorker = () => new Worker(new URL('./mp3.worker.ts', import.meta.url), { type: 'module' })

export async function encodeMp3(audio: RenderedAudio, signal: AbortSignal, createWorker = startWorker): Promise<Blob> {
  signal.throwIfAborted()
  const worker = createWorker()
  try {
    return await new Promise<Blob>((resolve, reject) => {
      signal.addEventListener('abort', () => reject(signal.reason), { once: true })
      worker.onmessage = ({ data }: MessageEvent<Mp3Result>) => {
        if ('blob' in data) resolve(data.blob)
        else reject(new Error(data.error))
      }
      worker.onerror = () => reject(new Error("the MP3 encoder couldn't be loaded"))
      worker.postMessage(audio)
    })
  } finally {
    worker.terminate()
  }
}
