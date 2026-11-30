import { describe, expect, it, vi } from 'vitest'
import { encodeMp3, type Mp3Result } from './mp3'
import { encode, MP3_BITRATE } from './mp3Encoder'
import type { RenderedAudio } from '../audio/render'

const tone = (seconds: number, level = 0.5): RenderedAudio => {
  const samples = new Float32Array(44100 * seconds).map((_, i) => level * Math.sin((2 * Math.PI * 440 * i) / 44100))
  return { sampleRate: 44100, channels: [samples, samples] }
}

// jsdom's Blob can't be read with arrayBuffer().
const bytesOf = (blob: Blob) =>
  new Promise<Uint8Array>((resolve) => {
    const reader = new FileReader()
    reader.onload = () => resolve(new Uint8Array(reader.result as ArrayBuffer))
    reader.readAsArrayBuffer(blob)
  })

describe('encode', () => {
  it('makes an MP3 at the chosen bitrate', async () => {
    const blob = await encode(tone(3))
    expect(blob.type).toBe('audio/mpeg')
    const bytes = await bytesOf(blob)
    // Starts with an MPEG-1 Layer III frame, or an ID3 tag before one.
    const isFrame = bytes[0] === 0xff && (bytes[1] & 0xfe) === 0xfa
    expect(isFrame || String.fromCharCode(...bytes.slice(0, 3)) === 'ID3').toBe(true)
    const expected = (MP3_BITRATE * 1000 * 3) / 8
    expect(bytes.length).toBeGreaterThan(expected * 0.95)
    expect(bytes.length).toBeLessThan(expected * 1.1)
  })

  it("doesn't change the samples it's given, even when they're too loud", async () => {
    const audio = tone(1, 3)
    const before = audio.channels[0].slice()
    await encode(audio)
    expect(audio.channels[0]).toEqual(before)
  })
})

describe('encodeMp3', () => {
  class FakeWorker {
    onmessage: ((e: { data: Mp3Result }) => void) | null = null
    onerror: (() => void) | null = null
    postMessage = vi.fn()
    terminate = vi.fn()
  }

  function start() {
    const worker = new FakeWorker()
    const abort = new AbortController()
    const audio = tone(1)
    const done = encodeMp3(audio, abort.signal, () => worker as unknown as Worker)
    return { worker, abort, audio, done }
  }

  it('hands the audio to the worker and gives back its MP3', async () => {
    const { worker, audio, done } = start()
    const blob = new Blob(['mp3'])
    expect(worker.postMessage).toHaveBeenCalledWith(audio)
    worker.onmessage!({ data: { blob } })
    expect(await done).toBe(blob)
    expect(worker.terminate).toHaveBeenCalledOnce()
  })

  it('reports a problem in the worker', async () => {
    const { worker, done } = start()
    worker.onmessage!({ data: { error: 'out of memory' } })
    await expect(done).rejects.toThrow('out of memory')
    expect(worker.terminate).toHaveBeenCalledOnce()
  })

  it("reports a worker that won't start", async () => {
    const { worker, done } = start()
    worker.onerror!()
    await expect(done).rejects.toThrow(/couldn't be loaded/)
    expect(worker.terminate).toHaveBeenCalledOnce()
  })

  it('stops the worker when aborted', async () => {
    const { worker, abort, done } = start()
    abort.abort()
    await expect(done).rejects.toThrow()
    expect(worker.terminate).toHaveBeenCalledOnce()
  })
})
