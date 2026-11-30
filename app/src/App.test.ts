import { fireEvent, render, waitFor } from '@testing-library/svelte'
import { flushSync, tick } from 'svelte'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import App from './App.svelte'
import { RecordingBackend } from './lib/audio/recordingBackend'
import { RenderError, type RenderedAudio, type RenderProgress, type SongRenderer } from './lib/audio/render'
import type { Mp3Maker } from './lib/export/mp3'
import { serializeSong } from './lib/song/songFile'
import { createDemoSong, songFromNotes } from './lib/song/song'

const key = (init: KeyboardEventInit) => window.dispatchEvent(new KeyboardEvent('keydown', init))

/** Starts the app and picks a template in the startup dialog. Most tests want the demo song to work with. */
function setup(template = 'Demo') {
  const { container, getByLabelText, getByTestId, getByText, queryByRole } = render(App, {
    backend: new RecordingBackend(),
  })
  ;(getByText(template, { selector: 'button' }) as HTMLButtonElement).click()
  flushSync()
  const grid = container.querySelector('.grid')!
  const notes = () => container.querySelectorAll('.note').length
  // Top row of the grid, where the demo song has no notes.
  const addNote = async () => {
    for (const type of ['pointerdown', 'pointerup']) {
      grid.dispatchEvent(new MouseEvent(type, { bubbles: true, clientX: 10, clientY: 5 }))
    }
    await tick()
  }
  const openFile = async (text: string) => {
    const input = getByTestId('song-file-input') as HTMLInputElement
    await fireEvent.change(input, { target: { files: [new File([text], 'song.litedaw.json')] } })
  }
  const title = () => container.querySelector('section[aria-label^="Piano roll"]')?.getAttribute('aria-label')
  return { container, getByLabelText, getByText, notes, addNote, openFile, queryByRole, title }
}

beforeEach(() => {
  Element.prototype.setPointerCapture = vi.fn()
})

describe('undo and redo', () => {
  it('starts with both buttons disabled', () => {
    const { getByLabelText } = setup()
    expect(getByLabelText('Undo')).toHaveProperty('disabled', true)
    expect(getByLabelText('Redo')).toHaveProperty('disabled', true)
  })

  it('undoes and redoes with the keyboard', async () => {
    const { notes, addNote, getByLabelText } = setup()
    const start = notes()
    await addNote()
    expect(notes()).toBe(start + 1)

    key({ key: 'z', metaKey: true })
    await tick()
    expect(notes()).toBe(start)
    expect(getByLabelText('Redo')).toHaveProperty('disabled', false)

    key({ key: 'z', metaKey: true, shiftKey: true })
    await tick()
    expect(notes()).toBe(start + 1)
  })

  it('also accepts Ctrl+Z and Ctrl+Y', async () => {
    const { notes, addNote } = setup()
    const start = notes()
    await addNote()
    key({ key: 'z', ctrlKey: true })
    await tick()
    expect(notes()).toBe(start)
    key({ key: 'y', ctrlKey: true })
    await tick()
    expect(notes()).toBe(start + 1)
  })

  it('undoes with the toolbar button', async () => {
    const { notes, addNote, getByLabelText } = setup()
    const start = notes()
    await addNote()
    ;(getByLabelText('Undo') as HTMLButtonElement).click()
    await tick()
    expect(notes()).toBe(start)
  })
})

describe('transport controls', () => {
  it('toggles play and pause with the spacebar', async () => {
    const { getByLabelText } = setup()
    key({ code: 'Space' })
    await tick()
    expect(getByLabelText('Pause')).toBeTruthy()
    key({ code: 'Space' })
    await tick()
    expect(getByLabelText('Play')).toBeTruthy()
  })

  it('returns to Play when stopped', async () => {
    const { getByLabelText } = setup()
    ;(getByLabelText('Play') as HTMLButtonElement).click()
    await tick()
    ;(getByLabelText('Stop') as HTMLButtonElement).click()
    await tick()
    expect(getByLabelText('Play')).toBeTruthy()
  })
})

describe('track list and piano roll', () => {
  it("opens a clip's pattern in the piano roll on double-click", async () => {
    const { container, title } = setup()
    expect(title()).toBe('Piano roll – Chords')
    // The demo song's melody clip is on the second track (56px rows), from tick 0.
    container.querySelector('.lanes')!.dispatchEvent(new MouseEvent('dblclick', { bubbles: true, clientX: 10, clientY: 76 }))
    await tick()
    expect(title()).toBe('Piano roll – Melody')
  })

  it('makes a new empty pattern and opens it', async () => {
    const { getByText, notes, title } = setup()
    getByText('+ Pattern').click()
    await tick()
    expect(title()).toBe('Piano roll – Pattern 3')
    expect(notes()).toBe(0)
  })

  it('deletes a selected note only while working in the piano roll', async () => {
    const { container, notes, addNote } = setup()
    const start = notes()
    await addNote() // Adds and selects a note.
    container.querySelector('.lanes')!.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true, button: 1 }))
    key({ key: 'Delete' })
    await tick()
    expect(notes()).toBe(start + 1)
  })
})

describe('instrument window', () => {
  async function openInstrument() {
    const result = setup()
    result.getByText('Instrument', { selector: 'button' }).click()
    await tick()
    const panel = result.container.querySelector('section[aria-label^="Instrument"]')!
    return { ...result, panel }
  }

  it("shows the selected pattern's instrument", async () => {
    const { panel } = await openInstrument()
    expect(panel.getAttribute('aria-label')).toBe('Instrument – Chords')
    expect(panel.querySelector('select')!.value).toBe('basic')
  })

  it('swaps the synth, and undo swaps it back', async () => {
    const { panel, getByLabelText } = await openInstrument()
    await fireEvent.change(panel.querySelector('select')!, { target: { value: 'fm' } })
    expect(panel.querySelector('select')!.value).toBe('fm')
    expect(getByLabelText('Ratio')).toBeTruthy()
    ;(getByLabelText('Undo') as HTMLButtonElement).click()
    await tick()
    expect(panel.querySelector('select')!.value).toBe('basic')
  })

  it('records a whole volume slide as one undo step, and keeps the volume when swapping synths', async () => {
    const { panel, getByLabelText } = await openInstrument()
    const slider = panel.querySelector<HTMLInputElement>('.volume input')!
    for (const value of ['0.9', '0.7', '0.5']) await fireEvent.input(slider, { target: { value } })
    expect(getByLabelText('Undo')).toHaveProperty('disabled', true)
    await fireEvent.change(slider, { target: { value: '0.5' } })
    expect(getByLabelText('Undo')).toHaveProperty('disabled', false)

    await fireEvent.change(panel.querySelector('select')!, { target: { value: 'fm' } })
    expect(slider.value).toBe('0.5')

    const undo = getByLabelText('Undo') as HTMLButtonElement
    undo.click()
    undo.click()
    await tick()
    expect(slider.value).toBe('1')
    expect(undo.disabled).toBe(true)
  })

  it('records a whole knob turn as one undo step', async () => {
    const { getByLabelText } = await openInstrument()
    const release = getByLabelText('Release')
    const turn = (type: string, y: number) =>
      release.dispatchEvent(new MouseEvent(type, { bubbles: true, button: 0, clientY: y }))
    turn('pointerdown', 200)
    turn('pointermove', 180)
    turn('pointermove', 150)
    await tick()
    expect(getByLabelText('Undo')).toHaveProperty('disabled', true)
    turn('pointerup', 150)
    await tick()
    const turned = release.getAttribute('aria-valuenow')
    expect(Number(turned)).toBeGreaterThan(0.05)
    ;(getByLabelText('Undo') as HTMLButtonElement).click()
    await tick()
    expect(release.getAttribute('aria-valuenow')).toBe('0.05')
    expect(getByLabelText('Undo')).toHaveProperty('disabled', true)
  })
})

describe('new song', () => {
  it('shows the startup dialog and leaves the song alone until something is picked', async () => {
    const { notes, getByText, queryByRole } = setup()
    const start = notes()
    await fireEvent.click(getByText('New'))
    expect(queryByRole('dialog', { name: 'Start a project' })).toBeTruthy()
    expect(notes()).toBe(start)
  })

  it('opens the dialog with Alt+N too', () => {
    const { queryByRole } = setup()
    key({ code: 'KeyN', altKey: true })
    flushSync()
    expect(queryByRole('dialog', { name: 'Start a project' })).toBeTruthy()
  })

  it('keeps the song and its undo steps when the dialog is closed', async () => {
    const { notes, addNote, getByText, getByLabelText, queryByRole } = setup()
    await addNote()
    const edited = notes()
    await fireEvent.click(getByText('New'))
    key({ key: 'Escape' })
    flushSync()
    expect(queryByRole('dialog')).toBeNull()
    expect(notes()).toBe(edited)
    expect(getByLabelText('Undo')).toHaveProperty('disabled', false)
  })

  it('replaces the song with the picked template, and undo brings the old one back', async () => {
    const { notes, getByText, getByLabelText } = setup()
    const start = notes()
    await fireEvent.click(getByText('New'))
    await fireEvent.click(getByText('Blank'))
    expect(notes()).toBe(0)
    ;(getByLabelText('Undo') as HTMLButtonElement).click()
    await tick()
    expect(notes()).toBe(start)
  })
})

describe('renaming and deleting tracks and patterns', () => {
  function setupMenu() {
    const view = setup()
    const { container, getByText, queryByRole } = view
    const names = (selector: string) => [...container.querySelectorAll(selector)].map((el) => el.textContent!.trim())
    const item = (selector: string, name: string) =>
      [...container.querySelectorAll(selector)].find((el) => el.textContent!.trim() === name)!
    const choose = async (selector: string, name: string, choice: string) => {
      await fireEvent.contextMenu(item(selector, name))
      await fireEvent.click(getByText(choice))
    }
    const undo = () => fireEvent.click(view.getByLabelText('Undo'))
    const clips = () => container.querySelectorAll('.clip').length
    const menu = () => queryByRole('dialog')
    const tracks = () => names('.header')
    const patterns = () => names('.pattern')
    return { ...view, choose, undo, clips, menu, tracks, patterns, item }
  }

  it('deletes a track and its clips as one undo step', async () => {
    const { choose, undo, clips, menu, tracks, patterns, getByLabelText } = setupMenu()
    await choose('.header', 'Chords', 'Delete track')
    expect(menu()).toBeNull()
    expect(tracks()).toEqual(['Melody'])
    expect(patterns()).toEqual(['Chords', 'Melody'])
    expect(clips()).toBe(1)
    await undo()
    expect(tracks()).toEqual(['Chords', 'Melody'])
    expect(clips()).toBe(2)
    expect(getByLabelText('Undo')).toHaveProperty('disabled', true)
  })

  it('deletes the open pattern and its clips, and opens another', async () => {
    const { choose, undo, clips, patterns, tracks, title } = setupMenu()
    expect(title()).toContain('Chords')
    await choose('.pattern', 'Chords', 'Delete pattern')
    expect(patterns()).toEqual(['Melody'])
    expect(tracks()).toEqual(['Chords', 'Melody'])
    expect(clips()).toBe(1)
    expect(title()).toContain('Melody')
    await undo()
    expect(patterns()).toEqual(['Chords', 'Melody'])
    expect(clips()).toBe(2)
  })

  it('can delete everything and start adding again', async () => {
    const { choose, clips, patterns, tracks, getByText } = setupMenu()
    for (const name of ['Chords', 'Melody']) {
      await choose('.pattern', name, 'Delete pattern')
      await choose('.header', name, 'Delete track')
    }
    expect([patterns(), tracks(), clips()]).toEqual([[], [], 0])
    await fireEvent.click(getByText('+ Pattern'))
    await fireEvent.click(getByText('+ Track'))
    expect([patterns(), tracks()]).toEqual([['Pattern 1'], ['Track 1']])
  })

  it.each([
    ['.header', 'track'],
    ['.pattern', 'pattern'],
  ])('renames from %s as one undo step', async (selector, kind) => {
    const { choose, undo, menu, tracks, patterns, getByLabelText, container } = setupMenu()
    const shown = kind === 'track' ? tracks : patterns
    await choose(selector, 'Melody', 'Rename')
    await fireEvent.input(getByLabelText(`New ${kind} name`), { target: { value: 'Lead' } })
    await fireEvent.submit(container.querySelector('form')!)
    expect(menu()).toBeNull()
    expect(shown()).toEqual(['Chords', 'Lead'])
    await undo()
    expect(shown()).toEqual(['Chords', 'Melody'])
  })

  it('changes nothing when the menu is closed', async () => {
    const { item, menu, tracks, getByLabelText, getByText } = setupMenu()
    await fireEvent.contextMenu(item('.header', 'Chords'))
    await fireEvent.keyDown(getByText('Rename'), { key: 'Escape' })
    expect(menu()).toBeNull()
    expect(tracks()).toEqual(['Chords', 'Melody'])
    expect(getByLabelText('Undo')).toHaveProperty('disabled', true)
  })
})

describe('exporting', () => {
  const audio: RenderedAudio = { sampleRate: 44100, channels: [new Float32Array(10), new Float32Array(10)] }
  const users = {
    guest: { guest: { onExit: vi.fn() } },
    'signed-in user': {
      account: { username: 'chris', onLogOut: vi.fn(), songs: { list: vi.fn(), load: vi.fn(), save: vi.fn(), remove: vi.fn() } },
    },
  }
  type User = keyof typeof users

  function setupExport(user: User = 'guest', renderer: SongRenderer = async () => audio) {
    const files: { name: string; blob: Blob }[] = []
    let blob: Blob
    URL.createObjectURL = vi.fn((b: Blob) => {
      blob = b
      return 'blob:test'
    }) as typeof URL.createObjectURL
    URL.revokeObjectURL = vi.fn()
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) {
      files.push({ name: this.download, blob })
    })
    const mp3Maker = vi.fn<Mp3Maker>(async () => new Blob(['mp3']))
    const view = render(App, { backend: new RecordingBackend(), renderer, mp3Maker, ...users[user] })
    view.getByRole('button', { name: 'Demo' }).click()
    flushSync()
    const click = (name: string) => fireEvent.click(view.getByRole('button', { name }))
    const dialog = () => view.queryByRole('dialog', { name: 'Export song' })
    return { ...view, files, click, dialog, mp3Maker }
  }

  afterEach(() => vi.restoreAllMocks())

  it.each(Object.keys(users) as User[])('lets a %s export in every format', async (user) => {
    const { files, click, dialog } = setupExport(user)
    for (const format of ['JSON', 'MP3', 'WAV']) {
      await click('Export')
      await click(`Export as ${format}`)
      await waitFor(() => expect(dialog()).toBeNull())
    }
    expect(files.map((f) => [f.name, f.blob.type])).toEqual([
      ['Untitled.litedaw.json', 'application/json'],
      ['Untitled.mp3', 'audio/mpeg'],
      ['Untitled.wav', 'audio/wav'],
    ])
    // 10 stereo 16-bit samples after the 44-byte header.
    expect(files[2].blob.size).toBe(44 + 40)
  })

  it('renders the song as it is now', async () => {
    const renderer = vi.fn<SongRenderer>(async () => audio)
    const { click, getByText, dialog } = setupExport('guest', renderer)
    await click('+ Track')
    await click('Export')
    await click('Export as WAV')
    await waitFor(() => expect(dialog()).toBeNull())
    expect(renderer.mock.lastCall![0].tracks.map((t) => t.name)).toContain('Track 3')
    expect(getByText('Track 3')).toBeTruthy()
  })

  it("exports at the toolbar's volume", async () => {
    const renderer = vi.fn<SongRenderer>(async () => audio)
    const { click, getByLabelText, dialog } = setupExport('guest', renderer)
    await fireEvent.input(getByLabelText('Volume'), { target: { value: '0.35' } })
    await click('Export')
    await click('Export as WAV')
    await waitFor(() => expect(dialog()).toBeNull())
    expect(renderer.mock.lastCall![1]).toBe(0.35)
  })

  it('shows the progress of a slow export, and stops it when cancelled', async () => {
    let options: RenderProgress | undefined
    const { click, dialog, getByRole, queryByRole } = setupExport('guest', (_song, _gain, o) => {
      options = o
      return new Promise((_, reject) => o!.signal!.addEventListener('abort', () => reject(o!.signal!.reason)))
    })
    await click('Export')
    await click('Export as WAV')
    expect(queryByRole('progressbar')).toBeNull()
    options!.onProgress!(0.5)
    await tick()
    expect((getByRole('progressbar') as HTMLProgressElement).value).toBe(0.5)
    await click('Cancel')
    expect(options!.signal!.aborted).toBe(true)
    expect(dialog()).toBeNull()
    await click('Export')
    expect(queryByRole('progressbar')).toBeNull()
    expect(queryByRole('alert')).toBeNull()
  })

  it('stops making an MP3 when cancelled', async () => {
    const { click, files, dialog, mp3Maker } = setupExport()
    let signal: AbortSignal | undefined
    mp3Maker.mockImplementation((_audio, s) => {
      signal = s
      return new Promise((_, reject) => s.addEventListener('abort', () => reject(s.reason)))
    })
    await click('Export')
    await click('Export as MP3')
    await waitFor(() => expect(signal).toBeTruthy())
    await click('Cancel')
    expect(signal!.aborted).toBe(true)
    expect(dialog()).toBeNull()
    // Opening it again shows no leftover error.
    await click('Export')
    expect(dialog()!.querySelector('[role=alert]')).toBeNull()
    expect(files).toEqual([])
  })

  it('shows the problem and stays open when the audio fails', async () => {
    const { click, files, findByRole, dialog } = setupExport('guest', async () => {
      throw new RenderError('No such plugin.')
    })
    await click('Export')
    await click('Export as WAV')
    expect((await findByRole('alert')).textContent).toBe('No such plugin.')
    expect(dialog()).toBeTruthy()
    expect(files).toEqual([])
  })

  it('makes no file if cancelled while rendering', async () => {
    let finish!: (audio: RenderedAudio) => void
    const { click, files, dialog } = setupExport('guest', () => new Promise((resolve) => (finish = resolve)))
    await click('Export')
    await click('Export as WAV')
    await click('Cancel')
    expect(dialog()).toBeNull()
    finish(audio)
    await tick()
    expect(files).toEqual([])
  })

  it("doesn't count audio as a saved copy of a guest's song, but does JSON", async () => {
    const ask = vi.spyOn(window, 'confirm').mockReturnValue(false)
    const { click, dialog } = setupExport()
    await click('+ Track')
    await click('Export')
    await click('Export as WAV')
    await waitFor(() => expect(dialog()).toBeNull())
    await click('Log in / Sign up')
    expect(ask).toHaveBeenCalledOnce()
    await click('Export')
    await click('Export as JSON')
    await click('Log in / Sign up')
    expect(ask).toHaveBeenCalledOnce()
  })
})

describe('opening song files', () => {
  it('replaces the song, and undo brings the old one back', async () => {
    const { notes, openFile, getByLabelText } = setup()
    const start = notes()
    const song = createDemoSong()
    await openFile(serializeSong(songFromNotes(song, song.patterns[0].notes.slice(0, 2))))
    await waitFor(() => expect(notes()).toBe(2))
    ;(getByLabelText('Undo') as HTMLButtonElement).click()
    await tick()
    expect(notes()).toBe(start)
  })

  it('shows an error and keeps the song for a bad file', async () => {
    const { notes, openFile, queryByRole } = setup()
    const start = notes()
    await openFile('not a song')
    await waitFor(() => expect(queryByRole('alert')).toBeTruthy())
    expect(notes()).toBe(start)
  })
})

describe('guest mode', () => {
  function setupGuest() {
    const onExit = vi.fn()
    const view = render(App, { backend: new RecordingBackend(), guest: { onExit } })
    view.getByRole('button', { name: 'Demo' }).click()
    flushSync()
    return { ...view, onExit }
  }

  it('works with files only and has no account features', () => {
    const { getByText, queryByText } = setupGuest()
    expect(getByText('Guest (not saved)')).toBeTruthy()
    expect(getByText('Open')).toBeTruthy()
    expect(queryByText('My songs')).toBeNull()
    expect(queryByText('Log out')).toBeNull()
  })

  it('goes back to the login screen straight away when nothing has changed', async () => {
    const { getByText, onExit } = setupGuest()
    const ask = vi.spyOn(window, 'confirm')
    await fireEvent.click(getByText('Log in / Sign up'))
    expect(ask).not.toHaveBeenCalled()
    expect(onExit).toHaveBeenCalledOnce()
    ask.mockRestore()
  })

  it('warns before leaving with an unsaved song, and stays if the guest cancels', async () => {
    const { getByText, onExit } = setupGuest()
    const ask = vi.spyOn(window, 'confirm').mockReturnValue(false)
    await fireEvent.click(getByText('+ Track'))
    await fireEvent.click(getByText('Log in / Sign up'))
    expect(ask).toHaveBeenCalledOnce()
    expect(onExit).not.toHaveBeenCalled()
    ask.mockReturnValue(true)
    await fireEvent.click(getByText('Log in / Sign up'))
    expect(onExit).toHaveBeenCalledOnce()
    ask.mockRestore()
  })
})

describe('startup dialog', () => {
  function launch() {
    const view = render(App, { backend: new RecordingBackend() })
    const dialog = () => view.queryByRole('dialog')
    const button = (name: string) => view.getByRole('button', { name }) as HTMLButtonElement
    const openFile = async (text: string) => {
      const input = view.getByTestId('song-file-input') as HTMLInputElement
      await fireEvent.change(input, { target: { files: [new File([text], 'song.litedaw.json')] } })
    }
    const notes = () => view.container.querySelectorAll('.note').length
    return { ...view, dialog, button, openFile, notes }
  }

  it('shows on launch over a blank song', () => {
    const { dialog, notes } = launch()
    expect(dialog()).toBeTruthy()
    expect(notes()).toBe(0)
  })

  it('starts a template as a new project with nothing to undo', () => {
    const { dialog, button, container } = launch()
    button('Demo').click()
    flushSync()
    expect(dialog()).toBeNull()
    expect(container.querySelectorAll('.note').length).toBeGreaterThan(0)
    expect(button('Undo').disabled).toBe(true)
  })

  it('starts an empty song for Blank', () => {
    const { dialog, button, notes } = launch()
    button('Blank').click()
    flushSync()
    expect(dialog()).toBeNull()
    expect(notes()).toBe(0)
  })

  it('closes with Esc, keeping the empty song', () => {
    const { dialog, notes } = launch()
    key({ key: 'Escape' })
    flushSync()
    expect(dialog()).toBeNull()
    expect(notes()).toBe(0)
  })

  it('ignores the app shortcuts while open', () => {
    const { dialog, button } = launch()
    key({ code: 'Space' })
    flushSync()
    expect(dialog()).toBeTruthy()
    expect(button('Play')).toBeTruthy()
  })

  it('opens a song file as a new project with nothing to undo', async () => {
    const { dialog, button, openFile, container } = launch()
    const song = createDemoSong()
    await openFile(serializeSong(songFromNotes(song, song.patterns[0].notes.slice(0, 2))))
    await waitFor(() => expect(dialog()).toBeNull())
    expect(container.querySelectorAll('.note').length).toBe(2)
    expect(button('Undo').disabled).toBe(true)
  })

  it('stays open and shows the problem for a bad file', async () => {
    const { dialog, openFile, getByRole } = launch()
    await openFile('not a song')
    await waitFor(() => expect(getByRole('dialog').textContent).toContain('not a song file'))
    expect(dialog()).toBeTruthy()
  })

  it('shows on entering guest mode, without My songs', () => {
    const view = render(App, { backend: new RecordingBackend(), guest: { onExit: vi.fn() } })
    expect(view.getByRole('dialog')).toBeTruthy()
    expect(view.queryByRole('button', { name: 'My songs…' })).toBeNull()
  })

  it.each(['template', 'file'])("doesn't count a newly started %s as unsaved work for a guest", async (kind) => {
    const ask = vi.spyOn(window, 'confirm').mockReturnValue(true)
    const onExit = vi.fn()
    const view = render(App, { backend: new RecordingBackend(), guest: { onExit } })
    if (kind === 'template') {
      await fireEvent.click(view.getByRole('button', { name: 'Demo' }))
    } else {
      const files = [new File([serializeSong(createDemoSong())], 'song.litedaw.json')]
      await fireEvent.change(view.getByTestId('song-file-input'), { target: { files } })
    }
    await waitFor(() => expect(view.queryByRole('dialog')).toBeNull())
    await fireEvent.click(view.getByText('Log in / Sign up'))
    expect(onExit).toHaveBeenCalledOnce()
    expect(ask).not.toHaveBeenCalled()
    ask.mockRestore()
  })
})
