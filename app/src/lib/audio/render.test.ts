import { describe, expect, it, vi } from 'vitest'
import { renderSong } from './render'
import { createWamInstrument, WAM_PLUGINS } from '../instruments/definitions'
import { createDemoSong, createPattern, type Song } from '../song/song'
import { volumeToGain } from './backend'
import { notesStartingIn } from './player'
import type { EngineNote, InstrumentEngine } from './voices'

// jsdom has no Web Audio, so this stands in for an OfflineAudioContext. It
// "renders" whatever samples a test gives it; what the real one sounds like is checked by ear.
function fakeAudio(samples: (length: number) => Float32Array = (length) => new Float32Array(length)) {
  const log: string[] = []
  const gains: { gain: { value: number }; connect: () => void }[] = []
  const played: EngineNote[] = []
  let length = 0
  const destination = {}
  const context = {
    destination,
    createGain() {
      const g = { gain: { value: 1 }, connect: vi.fn() }
      gains.push(g)
      return g
    },
    async startRendering() {
      log.push('render')
      const data = samples(length)
      return { numberOfChannels: 2, sampleRate: 44100, getChannelData: () => data }
    },
  }
  const engines: (InstrumentEngine & { dispose: ReturnType<typeof vi.fn> })[] = []
  const engine = () => () => {
    const e = { play: (n: EngineNote) => void played.push(n), update() {}, stopAll() {}, dispose: vi.fn() }
    engines.push(e)
    return e
  }
  const createContext = (n: number) => {
    length = n
    return context as unknown as OfflineAudioContext
  }
  return { createContext, destination, engine, engines, gains, played, log, length: () => length }
}

/** The demo song, with its first pattern playing on a plugin. */
function pluginSong(): Song {
  const song = createDemoSong()
  const instrument = createWamInstrument(WAM_PLUGINS[0])
  return { ...song, patterns: song.patterns.map((p, i) => (i === 0 ? { ...p, instrument } : p)) }
}

describe('renderSong', () => {
  it('plays every note of the song at its time, once', async () => {
    const audio = fakeAudio()
    const song = createDemoSong()
    await renderSong(song, 1, { createContext: audio.createContext, engine: audio.engine() })
    expect(audio.played).toHaveLength(song.patterns[0].notes.length + song.patterns[1].notes.length)
    // 120 BPM: a bar is 2 seconds. The last bar's chord starts at 6 s.
    expect(audio.played).toContainEqual({ pitch: 43, time: 6, duration: 2, velocity: 0.6 })
  })

  it('plays only what the clips play, cut to them', async () => {
    const audio = fakeAudio()
    const song = createDemoSong()
    const clip = { ...song.clips[0], start: 384, offset: 384, length: 192 }
    await renderSong({ ...song, clips: [clip] }, 1, { createContext: audio.createContext, engine: audio.engine() })
    expect(audio.played.map((n) => [n.pitch, n.time, n.duration])).toEqual([[45, 2, 1], [52, 2, 1], [60, 2, 1]])
  })

  it("uses each pattern's volume, and skips patterns that aren't placed", async () => {
    const audio = fakeAudio()
    const song = createDemoSong()
    const patterns = [{ ...song.patterns[0], volume: 0.5 }, song.patterns[1], createPattern('Unused', 384)]
    await renderSong({ ...song, patterns }, 1, { createContext: audio.createContext, engine: audio.engine() })
    expect(audio.gains.slice(1).map((g) => g.gain.value)).toEqual([volumeToGain(0.5), volumeToGain(1)])
    expect(audio.engines).toHaveLength(2)
  })

  it('plays everything through the overall volume', async () => {
    const audio = fakeAudio()
    await renderSong(createDemoSong(), 0.3, { createContext: audio.createContext, engine: audio.engine() })
    const [master, ...channels] = audio.gains
    expect(master.gain.value).toBe(0.3)
    expect(master.connect).toHaveBeenCalledExactlyOnceWith(audio.destination)
    for (const channel of channels) expect(channel.connect).toHaveBeenCalledExactlyOnceWith(master)
  })

  it('trims silence off the end, but not below the length of the song', async () => {
    const audio = fakeAudio()
    const { channels, sampleRate } = await renderSong(createDemoSong(), 1, {
      createContext: audio.createContext,
      engine: audio.engine(),
    })
    expect(sampleRate).toBe(44100)
    expect(channels.map((c) => c.length)).toEqual([8 * 44100, 8 * 44100])
  })

  it('keeps the fade-out of the last notes', async () => {
    const audio = fakeAudio((length) => {
      const data = new Float32Array(length)
      data[9 * 44100] = 0.1
      return data
    })
    const { channels } = await renderSong(createDemoSong(), 1, { createContext: audio.createContext, engine: audio.engine() })
    expect(channels[0].length).toBe(9 * 44100 + 1)
  })

  it('renders an empty song as silence', async () => {
    const audio = fakeAudio()
    const song = { ...createDemoSong(), clips: [] }
    const { channels } = await renderSong(song, 1, { createContext: audio.createContext, engine: audio.engine() })
    expect(channels[0].length).toBe(2 * 44100)
  })

  it('refuses a song that is too long, before making anything', async () => {
    const createContext = vi.fn()
    const song = { ...createDemoSong(), bpm: 0.5 }
    await expect(renderSong(song, 1, { createContext })).rejects.toThrow(/too long/)
    expect(createContext).not.toHaveBeenCalled()
  })

  it('releases the engines afterwards, even if it fails', async () => {
    const audio = fakeAudio(() => { throw new Error('out of memory') })
    const result = renderSong(createDemoSong(), 1, { createContext: audio.createContext, engine: audio.engine() })
    await expect(result).rejects.toThrow('out of memory')
    for (const e of audio.engines) expect(e.dispose).toHaveBeenCalledOnce()
  })
})

describe('songs with plugins', () => {
  const recorded = { sampleRate: 44100, channels: [] }

  it('are recorded in real time instead', async () => {
    const createContext = vi.fn()
    const record = vi.fn(async () => recorded)
    const song = pluginSong()
    const signal = new AbortController().signal
    const onProgress = vi.fn()
    expect(await renderSong(song, 0.3, { createContext, record, signal, onProgress })).toBe(recorded)
    const notes = notesStartingIn(song, 0, 1536)
    expect(record).toHaveBeenCalledExactlyOnceWith(song, notes, 8, 0.3, { signal, onProgress })
    expect(createContext).not.toHaveBeenCalled()
  })

  it("are rendered as usual if the plugin's pattern isn't placed anywhere", async () => {
    const audio = fakeAudio()
    const record = vi.fn(async () => recorded)
    const song = pluginSong()
    const clips = song.clips.slice(1)
    await renderSong({ ...song, clips }, 1, { createContext: audio.createContext, engine: audio.engine(), record })
    expect(record).not.toHaveBeenCalled()
    expect(audio.log).toEqual(['render'])
  })
})
