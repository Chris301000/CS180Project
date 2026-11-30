import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { recordSong } from './record'
import type { Chunk } from './recorder'
import { notesStartingIn } from './player'
import { playLengthTicks, createDemoSong, ticksToSeconds, type Song } from '../song/song'
import type { PluginHandle, PluginStatus } from './backend'
import type { EngineNote } from './voices'

// Stands in for a running AudioContext and recorder. Tests hand it the sound,
// a chunk at a time. 100 samples a second keeps the numbers small.
const RATE = 100

function fakePlugin(initial: PluginStatus) {
  const listeners = new Set<() => void>()
  const state = { status: initial, error: null as string | null }
  const handle: PluginHandle = {
    get status() { return state.status },
    get error() { return state.error },
    onStatusChange(l) {
      listeners.add(l)
      return () => listeners.delete(l)
    },
    createGui: async () => document.createElement('div'),
    destroyGui() {},
    getState: async () => ({}),
  }
  const set = (status: PluginStatus, error: string | null = null) => {
    Object.assign(state, { status, error })
    for (const l of listeners) l()
  }
  return { handle, set }
}

const settle = () => vi.advanceTimersByTimeAsync(0)

function start({ song = createDemoSong(), plugin = fakePlugin('ready'), timeout = 20_000, signal }: {
  song?: Song
  plugin?: ReturnType<typeof fakePlugin>
  timeout?: number
  signal?: AbortSignal
} = {}) {
  const played: EngineNote[] = []
  const engines: { dispose: ReturnType<typeof vi.fn> }[] = []
  const gains: { gain: { value: number }; connect: ReturnType<typeof vi.fn> }[] = []
  const context = {
    sampleRate: RATE,
    currentTime: 5,
    resume: vi.fn(async () => {}),
    close: vi.fn(async () => {}),
    createGain() {
      const g = { gain: { value: 1 }, connect: vi.fn() }
      gains.push(g)
      return g
    },
  }
  const input = { name: 'recorder' }
  const startRecorder = vi.fn()
  let onChunk!: (chunk: Chunk) => void
  const end = playLengthTicks(song)
  const onProgress = vi.fn()
  const done = recordSong(song, notesStartingIn(song, 0, end), ticksToSeconds(end, song), 0.3, {
    createContext: () => context as unknown as AudioContext,
    engine: () => {
      const e = { play: (n: EngineNote) => void played.push(n), update() {}, stopAll() {}, dispose: vi.fn(), plugin: plugin.handle }
      engines.push(e)
      return e
    },
    recorder: async (_context, listener) => {
      onChunk = listener
      return { input: input as unknown as AudioNode, start: startRecorder }
    },
    timeout,
    signal,
    onProgress,
  })
  // So a rejection that's expected later isn't reported as unhandled first.
  done.catch(() => {})
  /** Hands over a second of sound at a constant level. */
  const second = async (level: number) => {
    onChunk([new Float32Array(RATE).fill(level), new Float32Array(RATE).fill(-level)])
    await settle()
  }
  return { done, second, played, engines, gains, context, input, startRecorder, plugin, onProgress }
}

beforeEach(() => void vi.useFakeTimers())
afterEach(() => vi.useRealTimers())

describe('recordSong', () => {
  it('waits for plugins, gives them time to settle, then records from the first note', async () => {
    const r = start({ plugin: fakePlugin('loading') })
    await settle()
    expect(r.startRecorder).not.toHaveBeenCalled()
    expect(r.played).toEqual([])
    r.plugin.set('ready')
    await settle()
    expect(r.startRecorder).toHaveBeenCalledExactlyOnceWith(6)
    expect(Math.min(...r.played.map((n) => n.time))).toBe(6)
  })

  it('queues notes a little ahead as the recording goes on, each once', async () => {
    const r = start()
    await settle()
    const total = createDemoSong().patterns.reduce((sum, p) => sum + p.notes.length, 0)
    expect(r.played.length).toBeLessThan(total)
    expect(Math.max(...r.played.map((n) => n.time))).toBeLessThanOrEqual(8)
    for (let i = 0; i < 6; i++) await r.second(0.1)
    expect(r.played).toHaveLength(total)
    // The last bar's chord: 6 s into the song.
    expect(r.played).toContainEqual({ pitch: 43, time: 12, duration: 2, velocity: 0.6 })
  })

  it('stops once the song is over and silent, and trims the silence', async () => {
    const r = start()
    await settle()
    for (let i = 0; i < 8; i++) await r.second(0.1) // The song.
    await r.second(0.05) // Its fade-out.
    await r.second(0)
    const { channels, sampleRate } = await r.done
    expect(sampleRate).toBe(RATE)
    expect(channels.map((c) => c.length)).toEqual([900, 900])
    expect(channels[0][0]).toBeCloseTo(0.1)
    expect(channels[1][850]).toBeCloseTo(-0.05)
  })

  it("doesn't stop for silence in the middle of the song", async () => {
    const r = start()
    await settle()
    for (let i = 0; i < 7; i++) await r.second(0)
    await r.second(0.1)
    await r.second(0)
    expect((await r.done).channels[0].length).toBe(800)
  })

  it('stops after the longest fade-out, even if it never goes quiet', async () => {
    const r = start()
    await settle()
    for (let i = 0; i < 16; i++) await r.second(0.1)
    expect((await r.done).channels[0].length).toBe(1600)
  })

  it('records through the overall volume, into the recorder and not the speakers', async () => {
    const r = start()
    await settle()
    const [master, ...channels] = r.gains
    expect(master.gain.value).toBe(0.3)
    expect(master.connect).toHaveBeenCalledExactlyOnceWith(r.input)
    for (const channel of channels) expect(channel.connect).toHaveBeenCalledExactlyOnceWith(master)
  })

  it('reports progress through the song', async () => {
    const r = start()
    await settle()
    for (let i = 0; i < 4; i++) await r.second(0.1)
    expect(r.onProgress).toHaveBeenLastCalledWith(0.5)
  })

  it.each(['failed', 'blocked'] as const)('stops with the reason when a plugin is %s', async (status) => {
    const r = start({ plugin: fakePlugin('loading') })
    await settle()
    r.plugin.set(status, 'No such plugin.')
    await expect(r.done).rejects.toThrow('No such plugin.')
  })

  it('gives up on a plugin that never loads', async () => {
    const r = start({ plugin: fakePlugin('loading'), timeout: 50 })
    await vi.advanceTimersByTimeAsync(60)
    await expect(r.done).rejects.toThrow(/too long to load/)
  })

  it('gives up if the sound stops coming', async () => {
    const r = start({ timeout: 50 })
    await settle()
    await r.second(0.1)
    await vi.advanceTimersByTimeAsync(60)
    await expect(r.done).rejects.toThrow(/stopped before the song was over/)
  })

  it('stops and cleans up when cancelled', async () => {
    const abort = new AbortController()
    const r = start({ signal: abort.signal })
    await settle()
    await r.second(0.1)
    abort.abort()
    await expect(r.done).rejects.toThrow()
    for (const e of r.engines) expect(e.dispose).toHaveBeenCalledOnce()
    await vi.advanceTimersByTimeAsync(100)
    expect(r.context.close).toHaveBeenCalledOnce()
  })
})
