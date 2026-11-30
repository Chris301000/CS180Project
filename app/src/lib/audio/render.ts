// Turns a song into audio samples instead of playing it to the speakers, for
// exporting. Both ways of doing it use the same engines as playback:
//
// - Songs with only built-in synths are rendered in an OfflineAudioContext,
//   which runs as fast as the computer can.
// - Songs with plugins are recorded in real time (see record.ts). Plugins may
//   do some of their work on the page's main thread at real-world speed. For
//   example, Synth-101 reads its knobs 30 times a second and places each note
//   when the main thread hears of it. Rendering faster than real time leaves
//   that behind, so the sound and timing come out wrong.

import { playLengthTicks, ticksToSeconds, type Song } from '../song/song'
import { volumeToGain } from './backend'
import { channelsOf, notesStartingIn, type SongNote } from './player'
import { recordSong } from './record'
import { createEngine, type EngineNote, type InstrumentEngine } from './voices'

export interface RenderedAudio {
  /** Samples per second. */
  sampleRate: number
  /** One list of samples per speaker (left, right), each nominally -1 to 1. */
  channels: Float32Array[]
}

export interface RenderProgress {
  /** Aborting it stops the render, which then rejects. */
  signal?: AbortSignal
  /** Called with how much is done, 0–1, when it takes long enough to matter. */
  onProgress?: (done: number) => void
}

/** `masterGain` is the overall volume, 0–1, as for AudioBackend's setMasterGain. */
export type SongRenderer = (song: Song, masterGain: number, progress?: RenderProgress) => Promise<RenderedAudio>

/** A problem to show the user, e.g. a plugin that couldn't be loaded. */
export class RenderError extends Error {
  override name = 'RenderError'
}

export const SAMPLE_RATE = 44100
/** The longest song that can be rendered, as all its samples have to fit in memory. */
const MAX_SECONDS = 20 * 60
/** The most extra time the last notes get to fade out, in seconds. Silence left at the end is trimmed off. */
export const TAIL_SECONDS = 8
/** Quieter than this counts as silence (-80 dB). */
const SILENCE = 0.0001

interface RenderOptions extends RenderProgress {
  // Replaced in tests, as jsdom has no Web Audio.
  createContext?: (length: number, sampleRate: number) => OfflineAudioContext
  engine?: typeof createEngine
  record?: typeof recordSong
}

/**
 * Renders the whole song once, plus the fade-out of its last notes, as loud as
 * it plays. Throws `RenderError` rather than leave out a part that can't be played.
 */
export async function renderSong(song: Song, masterGain: number, options: RenderOptions = {}): Promise<RenderedAudio> {
  const {
    createContext = (length, sampleRate) => new OfflineAudioContext(2, length, sampleRate),
    engine = createEngine,
    record = recordSong,
    signal,
    onProgress,
  } = options

  const endTick = playLengthTicks(song)
  const seconds = ticksToSeconds(endTick, song)
  if (seconds > MAX_SECONDS) {
    throw new RenderError(`This song is too long to export as audio. The limit is ${MAX_SECONDS / 60} minutes.`)
  }

  const notes = notesStartingIn(song, 0, endTick)
  const used = new Set(notes.map((n) => n.channelId))
  if (song.patterns.some((p) => used.has(p.id) && p.instrument.type === 'wam')) {
    return record(song, notes, seconds, masterGain, { signal, onProgress })
  }

  const context = createContext(Math.ceil((seconds + TAIL_SECONDS) * SAMPLE_RATE), SAMPLE_RATE)
  const engines = buildChannels(context, context.destination, song, notes, masterGain, engine)
  try {
    for (const note of notes) engines.get(note.channelId)?.play(engineNote(note, song))
    const buffer = await context.startRendering()
    signal?.throwIfAborted()
    const channels = Array.from({ length: buffer.numberOfChannels }, (_, i) => buffer.getChannelData(i))
    return { sampleRate: buffer.sampleRate, channels: trimEnd(channels, Math.ceil(seconds * buffer.sampleRate)) }
  } finally {
    for (const e of engines.values()) e.dispose()
  }
}

/**
 * The song's channels, as in playback: each an engine into its own volume,
 * into the overall volume, into `output`. Only for patterns that play
 * anything, so a broken plugin nobody hears doesn't matter.
 */
export function buildChannels(
  context: BaseAudioContext,
  output: AudioNode,
  song: Song,
  notes: SongNote[],
  masterGain: number,
  engine: typeof createEngine,
): Map<string, InstrumentEngine> {
  const master = context.createGain()
  master.gain.value = masterGain
  master.connect(output)

  const used = new Set(notes.map((n) => n.channelId))
  const engines = new Map<string, InstrumentEngine>()
  for (const { id, instrument, volume } of channelsOf(song)) {
    if (!used.has(id)) continue
    const gain = context.createGain()
    gain.gain.value = volumeToGain(volume)
    gain.connect(master)
    engines.set(id, engine(context, gain, instrument))
  }
  return engines
}

/** A song note as an engine plays it, with the song starting at `startTime` seconds. */
export const engineNote = (note: SongNote, song: Song, startTime = 0): EngineNote => ({
  pitch: note.pitch,
  time: startTime + ticksToSeconds(note.start, song),
  duration: ticksToSeconds(note.duration, song),
  velocity: note.velocity,
})

export const isSilent = (samples: Float32Array) => samples.every((s) => Math.abs(s) < SILENCE)

/** Cuts silence off the end, but never to less than `minLength` samples. */
export function trimEnd(channels: Float32Array[], minLength: number): Float32Array[] {
  let end = channels[0]?.length ?? 0
  while (end > minLength && channels.every((c) => Math.abs(c[end - 1]) < SILENCE)) end--
  return channels.map((c) => c.subarray(0, end))
}
