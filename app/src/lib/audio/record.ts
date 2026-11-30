// Records a song in real time, without sending it to the speakers, for songs
// with plugins (render.ts says why). It takes as long as the song does.

import { ticksToSeconds, type Song } from '../song/song'
import type { PluginHandle } from './backend'
import type { SongNote } from './player'
import { createRecorder, type Chunk } from './recorder'
import {
  buildChannels,
  engineNote,
  isSilent,
  RenderError,
  SAMPLE_RATE,
  TAIL_SECONDS,
  trimEnd,
  type RenderedAudio,
  type RenderProgress,
} from './render'
import { createEngine, type InstrumentEngine } from './voices'

/** How long plugins get to take on their settings before the song starts, in seconds. */
const SETTLE_SECONDS = 1
/** How far ahead notes are queued, in seconds. */
const LOOKAHEAD = 2
/** Once the song is over, stop after this many seconds of silence. */
const SILENCE_SECONDS = 1
/** How long to wait for a plugin to load, or for more sound, in milliseconds. */
const TIMEOUT = 20_000

interface RecordOptions extends RenderProgress {
  // Replaced in tests, as jsdom has no Web Audio.
  createContext?: () => AudioContext
  engine?: typeof createEngine
  recorder?: typeof createRecorder
  timeout?: number
}

/** `notes` are all the song's notes in order, and `seconds` its length without the fade-out. */
export async function recordSong(
  song: Song,
  notes: SongNote[],
  seconds: number,
  masterGain: number,
  options: RecordOptions = {},
): Promise<RenderedAudio> {
  const {
    createContext = () => new AudioContext({ sampleRate: SAMPLE_RATE }),
    engine = createEngine,
    recorder: makeRecorder = createRecorder,
    timeout = TIMEOUT,
    signal,
    onProgress,
  } = options
  signal?.throwIfAborted()

  const context = createContext()
  let engines = new Map<string, InstrumentEngine>()
  try {
    let onChunk: (chunk: Chunk) => void = () => {}
    const recorder = await race(
      Promise.all([makeRecorder(context, (chunk) => onChunk(chunk)), context.resume()]).then(([r]) => r),
      timeout,
      "The browser didn't start the audio.",
      signal,
    )
    engines = buildChannels(context, recorder.input, song, notes, masterGain, engine)
    const plugins = [...engines.values()].flatMap((e) => e.plugin ?? [])
    await race(Promise.all(plugins.map(pluginReady)), timeout, 'A plugin took too long to load.', signal)

    const startTime = context.currentTime + SETTLE_SECONDS
    recorder.start(startTime)

    let queued = 0
    const queueUntil = (time: number) => {
      for (; queued < notes.length; queued++) {
        const note = notes[queued]
        if (startTime + ticksToSeconds(note.start, song) > time) return
        engines.get(note.channelId)?.play(engineNote(note, song, startTime))
      }
    }
    queueUntil(startTime + LOOKAHEAD)

    const chunks: Chunk[] = []
    let recorded = 0
    let silence = 0
    const songLength = Math.ceil(seconds * context.sampleRate)
    const maxLength = songLength + TAIL_SECONDS * context.sampleRate
    const finished = () => recorded >= maxLength || (recorded >= songLength && silence >= SILENCE_SECONDS * context.sampleRate)

    while (!finished()) {
      const next = new Promise<Chunk>((resolve) => (onChunk = resolve))
      // Chunks that arrived before this one was asked for can't be missed, as
      // each is a separate task and this loop runs to its await within one.
      const chunk = await race(next, timeout, 'The audio stopped before the song was over.', signal)
      chunks.push(chunk)
      recorded += chunk[0].length
      silence = recorded > songLength && chunk.every(isSilent) ? silence + chunk[0].length : 0
      // Queued here rather than on a timer, as browsers slow timers down in background tabs.
      queueUntil(startTime + recorded / context.sampleRate + LOOKAHEAD)
      onProgress?.(Math.min(1, recorded / songLength))
    }

    return { sampleRate: context.sampleRate, channels: trimEnd(join(chunks, maxLength), songLength) }
  } finally {
    for (const e of engines.values()) e.dispose()
    // Engines let their notes fade for a moment before tearing down.
    setTimeout(() => void context.close(), 100)
  }
}

/** Waits until a plugin has loaded. Throws if it can't be. */
function pluginReady(plugin: PluginHandle): Promise<void> {
  return new Promise((resolve, reject) => {
    const check = () => {
      if (plugin.status === 'loading') return
      stop()
      if (plugin.status === 'ready') resolve()
      else reject(new RenderError(plugin.error ?? "A plugin couldn't be loaded."))
    }
    const stop = plugin.onStatusChange(check)
    check()
  })
}

/** Waits for `promise`, but gives up after `ms` (with `message`) or when `signal` aborts. */
async function race<T>(promise: Promise<T>, ms: number, message: string, signal?: AbortSignal): Promise<T> {
  signal?.throwIfAborted()
  let timer: ReturnType<typeof setTimeout> | undefined
  let onAbort: (() => void) | undefined
  const stopped = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new RenderError(message)), ms)
    onAbort = () => reject(signal!.reason)
    signal?.addEventListener('abort', onAbort)
  })
  try {
    return await Promise.race([promise, stopped])
  } finally {
    clearTimeout(timer)
    if (onAbort) signal?.removeEventListener('abort', onAbort)
  }
}

/** Puts the chunks together, leaving out anything past `maxLength` samples. */
function join(chunks: Chunk[], maxLength: number): Float32Array[] {
  const total = Math.min(maxLength, chunks.reduce((sum, c) => sum + c[0].length, 0))
  return [0, 1].map((side) => {
    const out = new Float32Array(total)
    let at = 0
    for (const chunk of chunks) {
      out.set(chunk[side].subarray(0, total - at), at)
      at += chunk[side].length
      if (at >= total) break
    }
    return out
  })
}
