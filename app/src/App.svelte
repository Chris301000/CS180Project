<script lang="ts">
  import PianoRoll from './lib/pianoroll/PianoRoll.svelte'
  import Window from './lib/ui/Window.svelte'
  import StartupDialog from './lib/ui/StartupDialog.svelte'
  import ItemMenu from './lib/ui/ItemMenu.svelte'
  import ExportDialog, { type ExportFormat } from './lib/export/ExportDialog.svelte'
  import { download, safeFileName } from './lib/export/download'
  import { encodeMp3, type Mp3Maker } from './lib/export/mp3'
  import { encodeWav } from './lib/export/wav'
  import { RenderError, renderSong, type SongRenderer } from './lib/audio/render'
  import type { AudioBackend } from './lib/audio/backend'
  import { AudioPlayer } from './lib/audio/player'
  import Playlist from './lib/playlist/Playlist.svelte'
  import InstrumentPanel from './lib/instruments/InstrumentPanel.svelte'
  import type { Instrument } from './lib/instruments/definitions'
  import {
    createPattern,
    createTrack,
    findPattern,
    findTrack,
    formatPosition,
    ticksPerBar,
    type Pattern,
    type Song,
  } from './lib/song/song'
  import {
    addPattern,
    addTrack,
    nextName,
    removePattern,
    removeTrack,
    renamePattern,
    renameTrack,
    replacePattern,
    setBars,
  } from './lib/song/edits'
  import { PIANO_ROLL_ZOOM, PLAYLIST_ZOOM, type ZoomRange } from './lib/ui/zoom'
  import { TITLE_BAR_HEIGHT } from './lib/ui/windowGeometry'
  import { Transport } from './lib/song/transport'
  import { History } from './lib/song/history'
  import type { Viewport } from './lib/song/coords'
  import { parseSong, serializeSong, SongFileError, SONG_FILE_EXTENSION } from './lib/song/songFile'
  import type { SongStore } from './lib/cloud/songStore'
  import MySongs from './lib/cloud/MySongs.svelte'
  import { createBlankSong, loadTemplate, TEMPLATES } from './lib/song/templates'

  let {
    backend,
    account,
    guest,
    renderer = renderSong,
    mp3Maker = encodeMp3,
  }: {
    backend: AudioBackend
    /** Make the audio for exports, and an MP3 of it. Replaced in tests. */
    renderer?: SongRenderer
    mp3Maker?: Mp3Maker
    /**
     * The signed-in user: their name and Log out go at the right of the toolbar,
     * and Save / My songs use `songs` (their account) instead of files.
     * Omitted in most tests, where the app works with files only.
     */
    account?: { username: string; onLogOut: () => void; songs: SongStore }
    /**
     * Using the app without an account. Songs can still be opened from and
     * downloaded to files, but nothing is kept once the session ends.
     * `onExit` goes back to the login screen.
     */
    guest?: { onExit: () => void }
  } = $props()

  const SNAP_OPTIONS = [
    { label: 'Beat', beats: 1 },
    { label: '1/2 beat', beats: 1 / 2 },
    { label: '1/3 beat', beats: 1 / 3 },
    { label: '1/4 beat', beats: 1 / 4 },
    { label: '1/6 beat', beats: 1 / 6 },
    { label: 'None', beats: 0 },
  ]

  // The app starts with a blank song, and the startup dialog offers what to
  // begin with instead.
  const history = new History(createBlankSong())

  // The song is replaced as a whole on each edit (rather than mutated deeply),
  // so $state.raw avoids proxying every note object.
  let song = $state.raw(history.current)
  let canUndo = $state(false)
  let canRedo = $state(false)
  const transport = new Transport(() => song, () => backend.now())

  let snapBeats = $state(1 / 4)
  const snap = $derived(Math.round(song.ppq * snapBeats))

  function syncHistory() {
    song = history.current
    canUndo = history.canUndo
    canRedo = history.canRedo
  }

  function edit(next: Song) {
    history.push(next)
    syncHistory()
  }

  function undo() {
    history.undo()
    syncHistory()
  }

  function redo() {
    history.redo()
    syncHistory()
  }

  let fileInput: HTMLInputElement
  let fileError = $state('')

  function saveSong(name = 'song') {
    download(serializeSong(song), 'application/json', `${name}${SONG_FILE_EXTENSION}`)
    // There's a copy on disk now, so a guest has nothing to lose by leaving.
    if (!account) cleanSong = song
  }

  // Exporting. `exporting` is replaced on every export and cleared on closing
  // the dialog, so one that was given up on can tell and not hand over a file.
  let exportOpen = $state(false)
  let exporting = $state.raw<{ format: ExportFormat; abort: AbortController } | null>(null)
  let exportError = $state('')
  /** How much of a slow export is done, 0–1. */
  let exportProgress = $state<number | null>(null)

  function openExport() {
    exportError = ''
    exportOpen = true
  }

  function closeExport() {
    exportOpen = false
    exporting?.abort.abort()
    exporting = null
  }

  async function exportSong(format: ExportFormat) {
    const name = safeFileName(songName)
    exportError = ''
    if (format === 'json') {
      saveSong(name)
      closeExport()
      return
    }
    const job = { format, abort: new AbortController() }
    exporting = job
    exportProgress = null
    try {
      const audio = await renderer(song, volume, { signal: job.abort.signal, onProgress: (done) => (exportProgress = done) })
      if (exporting !== job) return
      const file = format === 'mp3' ? await mp3Maker(audio, job.abort.signal) : encodeWav(audio)
      if (exporting !== job) return
      download(file, format === 'mp3' ? 'audio/mpeg' : 'audio/wav', `${name}.${format}`)
      closeExport()
    } catch (err) {
      if (exporting !== job) return
      exporting = null
      exportError = err instanceof RenderError ? err.message : `Couldn't export the song: ${err instanceof Error ? err.message : 'unknown error'}`
    }
  }

  /** Leaves guest mode for the login screen, warning first if the song would be lost. */
  function exitGuest() {
    if (!guest) return
    if (hasChanges && !confirm("You're a guest, so this song isn't saved anywhere. Leave and lose it?")) return
    transport.stop()
    guest.onExit()
  }

  // Guests have nowhere to save, so warn before closing or reloading the tab
  // would throw their work away.
  $effect(() => {
    if (!guest || !hasChanges) return
    const warn = (e: BeforeUnloadEvent) => e.preventDefault()
    window.addEventListener('beforeunload', warn)
    return () => window.removeEventListener('beforeunload', warn)
  })

  async function openSong(file: File) {
    try {
      const loaded = parseSong(await file.text())
      const name = file.name.replace(/(\.litedaw)?\.json$/i, '') || 'Untitled'
      // An imported file isn't in the account yet; Save will add it as a new song.
      if (startupOpen) startProject(loaded, name)
      else switchSong(loaded, null, name)
      fileError = ''
    } catch (err) {
      fileError = err instanceof SongFileError ? err.message : 'Could not read that file.'
    }
  }

  // The startup dialog, shown on every launch and by New.
  let startupOpen = $state(true)
  // Whether it's the launch one. Then the song behind it is only a placeholder,
  // so what it starts has nothing to undo back to.
  let launching = true

  function startProject(next: Song, name: string) {
    switchSong(next, null, name, launching ? { resetHistory: true } : {})
    openPatternId = next.patterns[0]?.id ?? ''
    hideStartup()
  }

  function hideStartup() {
    startupOpen = false
    launching = false
  }

  function startFromTemplate(name: string) {
    const template = TEMPLATES.find((t) => t.name === name)
    if (!template || !okToDiscard()) return
    try {
      startProject(loadTemplate(template), 'Untitled')
      fileError = ''
    } catch (err) {
      fileError = err instanceof SongFileError ? `The ${name} template is broken: ${err.message}` : `Could not load the ${name} template.`
    }
  }

  /** ✕ or Esc. Keeps the song behind the dialog: the open one, or at launch the blank one the app started with. */
  function closeStartup() {
    hideStartup()
    fileError = ''
  }

  function onFileChosen(e: Event) {
    const input = e.currentTarget as HTMLInputElement
    const file = input.files?.[0]
    // Clear it so choosing the same file again still fires a change.
    input.value = ''
    if (file) openSong(file)
  }

  // Songs in the signed-in user's account. `cloudId` is the row the editor's song
  // was opened from or last saved to; saving again overwrites that row.
  let cloudId = $state<string | null>(null)
  let songName = $state('Untitled')
  // The song as last saved, opened or created. Edits replace `song` with a new
  // object, so comparing the two tells whether there are unsaved changes.
  let cleanSong = $state.raw<Song>(history.current)
  let saving = $state(false)
  let mySongsOpen = $state(false)
  const hasChanges = $derived(song !== cleanSong)
  const saveStatus = $derived(
    saving ? 'Saving…' : !cloudId ? 'Not saved yet' : hasChanges ? 'Unsaved changes' : 'Saved',
  )

  /**
   * Puts a different song in the editor: a new one, or one opened from the
   * account or a file. `id` is its row in the account, or null if it isn't saved.
   *
   * Signed out, this is an ordinary edit that undo can take back. Signed in,
   * the undo history starts over instead: otherwise undo could bring back the
   * previous song while Save still points at this one, and overwrite it.
   * `resetHistory` starts it over for everyone, for the dialog shown at launch.
   */
  function switchSong(
    next: Song,
    id: string | null,
    name: string,
    { resetHistory = account !== undefined } = {},
  ) {
    // The old position may be past the end of the new song.
    transport.stop()
    if (resetHistory) {
      history.reset(next)
      syncHistory()
    } else {
      edit(next)
    }
    cloudId = id
    songName = name
    cleanSong = song
  }

  /** Asks before throwing away unsaved work. Signed out, undo can recover it instead. */
  function okToDiscard(): boolean {
    if (!account || !hasChanges) return true
    const what = cloudId ? `changes to "${songName}"` : `"${songName}"`
    return confirm(`You haven't saved ${what}. Discard them?`)
  }

  /** Asks what to start. Nothing is thrown away unless something gets picked, so that's when it's checked. */
  function newSong() {
    mySongsOpen = false
    startupOpen = true
    fileError = ''
  }

  function importFile() {
    if (!okToDiscard()) return
    mySongsOpen = false
    fileInput.click()
  }

  /** Saves to the account: over the current song, or as a separate new one with `asNew`. */
  async function saveToAccount({ asNew = false } = {}) {
    if (!account || saving) return
    let name = songName.trim() || 'Untitled'
    if (asNew) {
      const chosen = prompt('Name for the new copy:', `${name} copy`)?.trim()
      if (!chosen) return
      name = chosen
    }
    const snapshot = song
    saving = true
    try {
      const saved = await account.songs.save(snapshot, name, asNew ? undefined : (cloudId ?? undefined))
      cloudId = saved.id
      songName = saved.name
      cleanSong = snapshot
      fileError = ''
    } catch (err) {
      fileError = `Couldn't save: ${err instanceof Error ? err.message : 'unknown error'}`
    } finally {
      saving = false
    }
  }

  async function openFromAccount(id: string) {
    if (!account || !okToDiscard()) return
    try {
      const { summary, song: loaded } = await account.songs.load(id)
      switchSong(loaded, summary.id, summary.name)
      mySongsOpen = false
      hideStartup()
      fileError = ''
    } catch (err) {
      const reason = err instanceof Error ? err.message : 'unknown error'
      fileError = err instanceof SongFileError ? reason : `Couldn't open that song: ${reason}`
    }
  }

  let playing = $state(transport.isPlaying)
  let loop = $state(transport.loop)
  let follow = $state(true)
  // Each view has its own horizontal zoom, in pixels per tick.
  let pianoRollZoom = $state(0.6)
  let playlistZoom = $state(0.1)
  let volume = $state(0.8)
  let positionText = $state('1:1:00')

  const viewport: Viewport = $derived({ pxPerTick: pianoRollZoom, rowHeight: 16 })

  // The two windows. Their positions and sizes live here rather than in the
  // windows, so they survive closing and reopening them. The playlist starts
  // across the top and the piano roll below it, so both can be seen at once.
  let playlistOpen = $state(true)
  const playlistRect = $state({ x: 8, y: 8, width: 1000, height: 280 })
  let pianoRollOpen = $state(true)
  const pianoRollRect = $state({ x: 40, y: 300, width: 900, height: 380 })
  let instrumentOpen = $state(false)
  const instrumentRect = $state({ x: 560, y: 320, width: 420, height: 200 })

  /**
   * Resizes the Instrument window to fit its content, e.g. a plugin's own
   * interface when it loads. It grows to the right and down from where it is,
   * but no further than the browser window.
   */
  function fitInstrumentWindow({ width, height }: { width: number; height: number }) {
    const BORDER = 2
    const MARGIN = 16
    instrumentRect.width = Math.min(width + BORDER, window.innerWidth - instrumentRect.x - MARGIN)
    instrumentRect.height = Math.min(height + TITLE_BAR_HEIGHT + BORDER, window.innerHeight - instrumentRect.y - MARGIN)
  }

  // The selected pattern: the one the piano roll edits and that clicking in a
  // track places. Opening a file or undoing past it can leave this pointing at
  // a pattern that no longer exists, so fall back to the first one.
  let openPatternId = $state(history.current.patterns[0]?.id ?? '')
  const openPattern = $derived(findPattern(song, openPatternId) ?? song.patterns[0])

  function editPattern(next: Pattern) {
    edit(replacePattern(song, next))
  }

  // Instrument and volume changes. While a knob or slider is moving, the song
  // is swapped in directly so the sound follows, but not recorded in the undo
  // history; letting go records one step from the song as it was before.

  type PatternSound = Partial<Pick<Pattern, 'instrument' | 'volume'>>

  function withSound(base: Song, changes: PatternSound): Song {
    const pattern = openPattern && findPattern(base, openPattern.id)
    return pattern ? replacePattern(base, { ...pattern, ...changes }) : base
  }

  function previewSound(changes: PatternSound) {
    song = withSound(history.current, changes)
  }

  function changeSound(changes: PatternSound) {
    const current = openPattern && findPattern(history.current, openPattern.id)
    // Comparing as JSON compares the instrument's settings, not which object it is.
    const same = (key: keyof PatternSound) => JSON.stringify(current?.[key]) === JSON.stringify(changes[key])
    if (!current || (Object.keys(changes) as (keyof PatternSound)[]).every(same)) {
      syncHistory() // Nothing changed after all; drop any preview.
    } else {
      edit(withSound(history.current, changes))
    }
  }

  /** Opens a pattern in the piano roll, e.g. when its clip is double-clicked. */
  function openInPianoRoll(patternId: string) {
    openPatternId = patternId
    pianoRollOpen = true
  }

  function newTrack() {
    edit(addTrack(song, createTrack(nextName('Track', song.tracks))))
  }

  /** Makes an empty pattern (4 bars, or the whole song if shorter), selects it and opens it. */
  function newPattern() {
    const pattern = createPattern(nextName('Pattern', song.patterns), Math.min(4, song.bars) * ticksPerBar(song))
    edit(addPattern(song, pattern))
    openInPianoRoll(pattern.id)
  }

  // The menu for renaming or deleting a track or pattern, while it's open.
  let itemMenu = $state<{ kind: 'track' | 'pattern'; id: string; x: number; y: number } | null>(null)
  const menuItem = $derived(
    itemMenu && (itemMenu.kind === 'track' ? findTrack(song, itemMenu.id) : findPattern(song, itemMenu.id)),
  )
  const menuClipCount = $derived(
    song.clips.filter((c) => (itemMenu?.kind === 'track' ? c.trackId : c.patternId) === itemMenu?.id).length,
  )

  function renameMenuItem(name: string) {
    if (!itemMenu) return
    const { kind, id } = itemMenu
    edit(kind === 'track' ? renameTrack(song, id, name) : renamePattern(song, id, name))
    itemMenu = null
  }

  function deleteMenuItem() {
    if (!itemMenu) return
    const { kind, id } = itemMenu
    edit(kind === 'track' ? removeTrack(song, id) : removePattern(song, id))
    itemMenu = null
  }

  function onBarsChange(e: Event & { currentTarget: HTMLInputElement }) {
    edit(setBars(song, Number(e.currentTarget.value)))
    // If the length was refused (too short for the clips), show the real one again.
    e.currentTarget.value = String(song.bars)
  }

  $effect(() => transport.subscribe(() => (playing = transport.isPlaying)))
  $effect(() => {
    transport.loop = loop
  })
  $effect(() => backend.setMasterGain(volume))
  let player: AudioPlayer | undefined
  $effect(() => {
    player = new AudioPlayer(() => song, transport, backend)
    return () => player?.dispose()
  })
  // Keep the backend's channels (one instrument per pattern) in step with the
  // song, playing or not, so changes like the volume slider are heard at once.
  // syncChannels reads `song`, so this runs again whenever the song changes.
  $effect(() => player?.syncChannels())

  $effect(() => {
    let raf = 0
    const frame = () => {
      positionText = formatPosition(transport.position(), song)
      raf = requestAnimationFrame(frame)
    }
    raf = requestAnimationFrame(frame)
    return () => cancelAnimationFrame(raf)
  })

  function togglePlay() {
    // Browsers only allow audio to begin from a user gesture, and this is one.
    backend.start()
    transport.toggle()
  }

  function onKeydown(e: KeyboardEvent) {
    // These dialogs handle their own keys, and nothing behind them should react.
    if (startupOpen || exportOpen) return
    if (e.target instanceof HTMLElement && e.target.closest('input, select, textarea')) return
    const mod = e.metaKey || e.ctrlKey
    if (e.code === 'Space') {
      e.preventDefault()
      togglePlay()
    } else if (mod && e.key.toLowerCase() === 'z') {
      e.preventDefault()
      if (e.shiftKey) redo()
      else undo()
    } else if (mod && e.key.toLowerCase() === 'y') {
      e.preventDefault()
      redo()
    } else if (mod && e.key.toLowerCase() === 's') {
      e.preventDefault()
      if (account) saveToAccount()
      else saveSong()
    } else if (mod && e.key.toLowerCase() === 'o') {
      e.preventDefault()
      if (account) mySongsOpen = true
      else fileInput.click()
    } else if (e.altKey && e.code === 'KeyN') {
      // Ctrl/Cmd+N is the browser's new window and can't be taken over.
      e.preventDefault()
      newSong()
    } else if (e.key === 'F5') {
      // F5 and F7 are FL's keys for these windows. F5 would otherwise reload the page.
      e.preventDefault()
      playlistOpen = !playlistOpen
    } else if (e.key === 'F7') {
      e.preventDefault()
      pianoRollOpen = !pianoRollOpen
    } else if (e.key === 'F8') {
      e.preventDefault()
      instrumentOpen = !instrumentOpen
    }
  }
</script>

<svelte:window onkeydown={onKeydown} />

<div class="app">
  <header class="toolbar">
    <button class="file" onclick={newSong} title="Start a new project (Alt+N)">New</button>
    {#if account}
      <button class="file" onclick={() => (mySongsOpen = true)} title="Open one of your saved songs (Ctrl/Cmd+O)">
        My songs
      </button>
      <input
        class="song-name"
        bind:value={songName}
        aria-label="Song name"
        maxlength="100"
        onkeydown={(e) => e.key === 'Enter' && saveToAccount()}
      />
      <button class="file" onclick={() => saveToAccount()} disabled={saving} title="Save to your account (Ctrl/Cmd+S)">
        Save
      </button>
      <button
        class="file"
        onclick={() => saveToAccount({ asNew: true })}
        disabled={saving}
        title="Save a separate copy to your account, leaving the original as it was"
      >
        Save as new
      </button>
      <span class="save-status" class:unsaved={saveStatus !== 'Saved'}>{saveStatus}</span>
    {:else}
      <button class="file" onclick={() => fileInput.click()} title="Open a song file (Ctrl/Cmd+O)">Open</button>
      <button class="file" onclick={() => saveSong()} title="Save the song to a file (Ctrl/Cmd+S)">Save</button>
    {/if}
    <button class="file" onclick={openExport} title="Export the song as a project file or audio">Export</button>
    <input
      bind:this={fileInput}
      type="file"
      accept="{SONG_FILE_EXTENSION},.json,application/json"
      onchange={onFileChosen}
      hidden
      data-testid="song-file-input"
    />

    <button
      class="file"
      onclick={() => (playlistOpen = !playlistOpen)}
      aria-pressed={playlistOpen}
      title="Show or hide the playlist (F5)"
    >
      Playlist
    </button>
    <button
      class="file"
      onclick={() => (pianoRollOpen = !pianoRollOpen)}
      aria-pressed={pianoRollOpen}
      title="Show or hide the piano roll (F7)"
    >
      Piano roll
    </button>
    <button
      class="file"
      onclick={() => (instrumentOpen = !instrumentOpen)}
      aria-pressed={instrumentOpen}
      title="Show or hide the selected pattern's instrument (F8)"
    >
      Instrument
    </button>

    <button class="play" onclick={togglePlay} aria-label={playing ? 'Pause' : 'Play'}>
      {playing ? '❚❚' : '▶'}
    </button>
    <button onclick={() => transport.stop()} aria-label="Stop">■</button>
    <output class="position">{positionText}</output>
    <span class="bpm">{song.bpm} BPM</span>
    <label title="Song length in bars">
      Bars
      <input class="bars" type="number" min="1" max="9999" value={song.bars} onchange={onBarsChange} />
    </label>

    <button onclick={undo} disabled={!canUndo} aria-label="Undo" title="Undo (Ctrl/Cmd+Z)">↶</button>
    <button onclick={redo} disabled={!canRedo} aria-label="Redo" title="Redo (Ctrl/Cmd+Shift+Z)">↷</button>
    <label>
      Snap
      <select bind:value={snapBeats}>
        {#each SNAP_OPTIONS as option (option.label)}
          <option value={option.beats}>{option.label}</option>
        {/each}
      </select>
    </label>

    <label><input type="checkbox" bind:checked={loop} /> Loop</label>
    <label><input type="checkbox" bind:checked={follow} /> Follow</label>
    <label>
      Volume
      <input type="range" min="0" max="1" step="0.01" bind:value={volume} />
    </label>
    {#if fileError}
      <span class="error" role="alert">
        {fileError}
        <button class="dismiss" onclick={() => (fileError = '')} aria-label="Dismiss">✕</button>
      </span>
    {/if}
    {#if account}
      <span class="account">
        <span class="username" title="Signed in">{account.username}</span>
        <button class="file" onclick={account.onLogOut}>Log out</button>
      </span>
    {:else if guest}
      <span class="account">
        <span class="username" title="Songs aren't saved when you leave. Use Save to download a copy.">
          Guest (not saved)
        </span>
        <button class="file" onclick={exitGuest} title="Log in or sign up to save songs to an account">
          Log in / Sign up
        </button>
      </span>
    {/if}
  </header>

  <!-- A reusable piece of markup, like a small template. Both windows use it for their zoom slider. -->
  {#snippet zoomSlider(label: string, range: ZoomRange, value: number, set: (z: number) => void)}
    <label title="{label} (or Ctrl+mouse wheel)">
      Zoom
      <input
        type="range"
        aria-label={label}
        min={range.min}
        max={range.max}
        step="0.005"
        {value}
        oninput={(e) => set(Number(e.currentTarget.value))}
      />
    </label>
  {/snippet}

  <!-- The workspace: the area under the toolbar where windows float. -->
  <main class="workspace">
    {#if playlistOpen}
      <Window
        title="Playlist"
        bind:x={playlistRect.x}
        bind:y={playlistRect.y}
        bind:width={playlistRect.width}
        bind:height={playlistRect.height}
        minWidth={360}
        minHeight={160}
        onClose={() => (playlistOpen = false)}
      >
        <!-- A snippet named like a prop is passed as that prop: here, Window's `actions`. -->
        {#snippet actions()}
          {@render zoomSlider('Playlist zoom', PLAYLIST_ZOOM, playlistZoom, (z) => (playlistZoom = z))}
        {/snippet}
        <Playlist
          {song}
          {transport}
          pxPerTick={playlistZoom}
          {snap}
          {follow}
          selectedPatternId={openPattern?.id}
          onEdit={edit}
          onSelectPattern={(id) => (openPatternId = id)}
          onOpenPattern={openInPianoRoll}
          onNewPattern={newPattern}
          onAddTrack={newTrack}
          onItemMenu={(kind, id, x, y) => (itemMenu = { kind, id, x, y })}
          onZoom={(z) => (playlistZoom = z)}
        />
      </Window>
    {/if}

    {#if pianoRollOpen}
      <Window
        title={openPattern ? `Piano roll – ${openPattern.name}` : 'Piano roll'}
        bind:x={pianoRollRect.x}
        bind:y={pianoRollRect.y}
        bind:width={pianoRollRect.width}
        bind:height={pianoRollRect.height}
        minWidth={320}
        minHeight={180}
        onClose={() => (pianoRollOpen = false)}
      >
        {#snippet actions()}
          {@render zoomSlider('Piano roll zoom', PIANO_ROLL_ZOOM, pianoRollZoom, (z) => (pianoRollZoom = z))}
        {/snippet}
        {#if openPattern}
          <PianoRoll
            {song}
            pattern={openPattern}
            {transport}
            {viewport}
            {snap}
            {follow}
            onEdit={editPattern}
            onZoom={(z) => (pianoRollZoom = z)}
          />
        {:else}
          <p class="empty">This song has no patterns.</p>
        {/if}
      </Window>
    {/if}

    {#if instrumentOpen}
      <Window
        title={openPattern ? `Instrument – ${openPattern.name}` : 'Instrument'}
        bind:x={instrumentRect.x}
        bind:y={instrumentRect.y}
        bind:width={instrumentRect.width}
        bind:height={instrumentRect.height}
        minWidth={280}
        minHeight={140}
        onClose={() => (instrumentOpen = false)}
      >
        {#if openPattern}
          <InstrumentPanel
            instrument={openPattern.instrument}
            channelId={openPattern.id}
            audio={backend}
            volume={openPattern.volume}
            onInput={(instrument) => previewSound({ instrument })}
            onChange={(instrument) => changeSound({ instrument })}
            onVolumeInput={(volume) => previewSound({ volume })}
            onVolumeChange={(volume) => changeSound({ volume })}
            onPreferredSize={fitInstrumentWindow}
          />
        {:else}
          <p class="empty">This song has no patterns.</p>
        {/if}
      </Window>
    {/if}
  </main>
  {#if account && mySongsOpen}
    <MySongs
      store={account.songs}
      currentId={cloudId}
      onOpen={openFromAccount}
      onImport={importFile}
      onClose={() => (mySongsOpen = false)}
    />
  {/if}

  {#if exportOpen}
    <ExportDialog
      busy={exporting?.format ?? null}
      progress={exportProgress}
      error={exportError}
      onExport={exportSong}
      onClose={closeExport}
    />
  {/if}

  {#if itemMenu && menuItem}
    <ItemMenu
      kind={itemMenu.kind}
      name={menuItem.name}
      clipCount={menuClipCount}
      x={itemMenu.x}
      y={itemMenu.y}
      onRename={renameMenuItem}
      onDelete={deleteMenuItem}
      onClose={() => (itemMenu = null)}
    />
  {/if}

  <!-- My songs opens in its place, and closing that comes back here. -->
  {#if startupOpen && !mySongsOpen}
    <StartupDialog
      templates={TEMPLATES.map((t) => t.name)}
      error={fileError}
      onTemplate={startFromTemplate}
      onOpen={importFile}
      onMySongs={account ? () => (mySongsOpen = true) : undefined}
      onClose={closeStartup}
    />
  {/if}
</div>

<style>
  .app {
    display: flex;
    flex-direction: column;
    height: 100vh;
  }

  .toolbar {
    display: flex;
    align-items: center;
    gap: 12px;
    padding: 8px 12px;
    background: var(--panel);
    border-bottom: 1px solid var(--line-strong);
    flex-wrap: wrap;
  }

  button {
    width: 32px;
    height: 28px;
    border: 1px solid var(--line-strong);
    border-radius: 4px;
    background: var(--button);
    color: var(--text);
    cursor: pointer;
    font-size: 12px;
  }

  button:hover:not(:disabled) {
    background: var(--button-hover);
  }

  button:disabled {
    opacity: 0.4;
    cursor: default;
  }

  select {
    background: var(--button);
    color: var(--text);
    border: 1px solid var(--line-strong);
    border-radius: 4px;
    padding: 3px 4px;
  }

  .play {
    color: var(--accent);
  }

  .file {
    width: auto;
    padding: 0 10px;
  }

  .error {
    display: flex;
    align-items: center;
    gap: 6px;
    color: #ff7a7a;
  }

  .song-name {
    width: 140px;
    padding: 4px 8px;
    border: 1px solid var(--line-strong);
    border-radius: 4px;
    background: var(--roll-bg);
    color: var(--text);
    font: inherit;
  }

  .save-status {
    color: var(--text-dim);
    font-size: 12px;
  }

  .save-status.unsaved {
    color: var(--note-selected);
  }

  .account {
    display: flex;
    align-items: center;
    gap: 8px;
    margin-left: auto;
  }

  .username {
    color: var(--text-dim);
  }

  .dismiss {
    width: 22px;
    height: 22px;
  }

  .position {
    min-width: 72px;
    padding: 4px 8px;
    border-radius: 4px;
    background: var(--roll-bg);
    font-family: var(--mono);
    color: var(--accent);
    text-align: center;
  }

  .bpm {
    color: var(--text-dim);
    font-family: var(--mono);
  }

  label {
    display: flex;
    align-items: center;
    gap: 4px;
    color: var(--text-dim);
  }

  .file[aria-pressed='true'] {
    border-color: var(--accent);
    color: var(--accent);
  }

  .bars {
    width: 52px;
    background: var(--button);
    color: var(--text);
    border: 1px solid var(--line-strong);
    border-radius: 4px;
    padding: 3px 4px;
  }

  .empty {
    margin: 0;
    padding: 16px;
    color: var(--text-dim);
  }

  /* position: relative makes this the box windows are positioned in. */
  .workspace {
    position: relative;
    flex: 1;
    min-height: 0;
    overflow: hidden;
  }
</style>
