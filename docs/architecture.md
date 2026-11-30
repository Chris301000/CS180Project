# Architecture

How GRWBY fits together. For setup, see the [README](../README.md).

The song is the single source of truth. The views draw it, edits replace it with a
new version, and the audio side reads it to make sound. `Transport` owns the playback
position, so the playhead and the audio stay in sync.

Arrows show the direction data or commands flow. `Song` appears in several diagrams,
and it is the same object each time. Grey dashed boxes are planned.

## The song

```mermaid
flowchart LR
  Song["Song<br/>tempo, length"] --> Tracks["Tracks"]
  Song --> Patterns["Patterns<br/>length, volume"]
  Song --> Clips["Clips<br/>start, offset, length"]
  Patterns --> Notes["Notes"]
  Patterns --> Instrument["Instrument<br/>Simple, FM or WAM plugin"]
  Clips -. "plays" .-> Patterns
  Clips -. "is on" .-> Tracks
```

A pattern is a set of notes with one instrument. A clip places part of a pattern on a
track, and a pattern can be placed any number of times. Positions and lengths are in
ticks (96 per beat), so they depend on neither the zoom nor the tempo.

## Editing

Views never change the song. They report a new one to `App`, which puts it in
`History`.

```mermaid
flowchart LR
  Playlist["Playlist"] -- "onEdit" --> App["App<br/>edit()"]
  Roll["PianoRoll"] -- "onEdit" --> App
  Panel["InstrumentPanel"] -- "onInput, onChange" --> App
  Menu["ItemMenu"] -- "rename, delete" --> App
  Dialog["StartupDialog, MySongs,<br/>Open"] -- "a different song" --> App
  Tempo["Tempo control"] -- "tempo change" --> App
  App -- "push, reset, undo, redo" --> History["History"]
  History -- "current song" --> Song["Song"]
  Song -- "redraw" --> Views["All views"]

  classDef planned fill:#f3f3f3,stroke:#888,color:#222,stroke-dasharray:5 3
  class Tempo planned
```

The new songs are made by pure functions in `edits.ts` and `clips.ts`. A drag, knob
turn or slider move is previewed while it happens, and recorded once, as one undo step,
when it ends.

## Playback

`Transport` owns the position. The playhead and the audio both follow it. Everything
inside the `AudioBackend` box is hidden from the rest of the app.

```mermaid
flowchart LR
  Play["Play / Pause / Stop / Seek"] -- "commands" --> Transport["Transport<br/>position and clock"]
  Transport -- "playhead position" --> Views["Playlist, PianoRoll"]
  Transport -- "position, play state" --> Player["AudioPlayer<br/>schedules notes"]
  Song["Song"] -- "clips, notes, instruments" --> Player
  Player -- "channels, notes with exact times" --> Backend
  Volume["Volume"] -- "master gain" --> Backend
  Backend -- "audio clock" --> Transport

  subgraph Backend["AudioBackend: WebAudioBackend"]
    Channels["Channels<br/>one per pattern"] --> Engine["InstrumentEngine"]
    Engine --> Gain["Pattern volume"] --> Master["Master gain"] --> Output["Audio output"]
  end
```

Every pattern has one channel, which lives as long as the pattern does and holds one
engine:

- **Voice engines** (Simple and FM) build a short-lived voice for each note.
- **The WAM engine** creates the plugin once, and sends it timed MIDI events. It hands
  the plugin's interface and settings to `WamEditor` through a `PluginHandle`.

`AudioPlayer` runs on a 25 ms timer and queues notes 100 ms ahead.

## Files and accounts

```mermaid
flowchart LR
  Gate["AuthGate"] -- "account or guest" --> App["App"]
  Login["LoginScreen"] -- "log in, sign up" --> Auth["Supabase Auth"]
  Auth -- "session" --> Gate
  App -- "save, load, list, remove" --> Store["SongStore"]
  Store --> Db["Supabase songs table"]
  App -- "song" --> File["songFile.ts<br/>serializeSong, parseSong"]
  File -- "checked song" --> App
  Store -- "same JSON as a file" --> File
  Disk["Song files, templates"] --> File
```

`App` is only shown after logging in or continuing as a guest. Songs in an account are
stored as the same JSON as a song file, so both go through `parseSong`. Which rows a
user can reach is decided by Row Level Security in the database, not by the app.

## Export

```mermaid
flowchart LR
  Dialog["ExportDialog"] --> App["App"]
  App -- "JSON" --> File["serializeSong"]
  App -- "MP3, WAV" --> Render["renderSong"]
  Render -- "built-in synths only" --> Offline["OfflineAudioContext"]
  Render -- "any plugin" --> Record["recordSong<br/>real time, silent"]
  Offline -- "samples" --> Encode["WAV writer, or<br/>MP3 encoder in a worker"]
  Record -- "samples" --> Encode
  Encode --> Download["Download"]
  File --> Download
```

Both ways of rendering reuse the playback engines and `notesStartingIn`. Songs with
plugins are recorded in real time because a plugin may do some of its work on the main
thread at real-world speed, which a faster render would leave behind.

## Rules

- **All song changes go through `History`.** Edits never change a song in place. They
  return a new one, or the same object if nothing changed, so undo always works and has
  no empty steps. Loading another song while signed in, or from the dialog at launch,
  starts the history over instead, so undo can't bring back one song and save it over
  another.
- **`Song` stays plain and JSON-serializable.** It holds instrument *settings*. Live
  engines and audio nodes belong to the audio side, which works from those settings.
- **`Transport` is the only owner of playback position.** Its clock comes from
  `AudioBackend.now()`, so the playhead and the sound share one timeline.
- **View state is not song state.** Zoom, snap, selection, window positions and the
  toolbar's volume are not saved with the song or tracked by undo.
- **The audio API is hidden behind `AudioBackend`.** The anticipated change is replacing
  Web Audio, so views, songs and playback never use Web Audio types. Playing through
  another API means writing a new backend and choosing it in `main.ts`, and export goes
  through `SongRenderer` in the same way. Saved songs keep working.
- **A new kind of instrument** adds its settings to `definitions.ts`, its editor to
  `editors.ts` and its engine to `voices.ts`. TypeScript reports any that's missing.
- **Only approved plugins load.** A plugin is third-party code that runs in the app's
  page, so a song naming any other URL keeps it but doesn't load it. Never load a plugin
  because a song says to. Approved plugins are in `WAM_PLUGINS`.
- **Songs from outside are checked first** by `parseSong`. Song files store no IDs
  (clips point to patterns and tracks by position). Everything gets fresh IDs when a
  file is opened, so they can't collide.
- **Song files carry a `format` and `version`.** Raise `SONG_FILE_VERSION` when the saved
  shape changes, and keep `parseSong` able to read older versions. The format's name
  (`lite-daw-song`, `.litedaw.json`) is from before the project was called GRWBY, and
  stays so existing songs still open.

## Where it lives in the code

Paths are under `app/src/`.

| Part | Code |
| --- | --- |
| Toolbar, windows, wiring | `App.svelte` |
| `Song`, tracks, patterns, clips | `lib/song/song.ts` |
| Edits | `lib/song/edits.ts` (notes, patterns, tracks), `lib/song/clips.ts` (clips) |
| `History` | `lib/song/history.ts` |
| `Transport` | `lib/song/transport.ts` |
| Song files, templates | `lib/song/songFile.ts`, `lib/song/templates.ts` |
| Playlist, piano roll | `lib/playlist/Playlist.svelte`, `lib/pianoroll/PianoRoll.svelte` |
| Instruments and their editors | `lib/instruments/` |
| Windows, dialogs, menus, knobs | `lib/ui/` |
| `AudioBackend` | `lib/audio/backend.ts` |
| Web Audio backend | `lib/audio/webAudioBackend.ts` |
| Silent backend for tests | `lib/audio/recordingBackend.ts` |
| `AudioPlayer` | `lib/audio/player.ts` |
| Engines | `lib/audio/voices.ts` (built in), `lib/audio/wamEngine.ts` (plugins) |
| Rendering for export | `lib/audio/render.ts`, `lib/audio/record.ts`, `lib/audio/recorder.ts` |
| Export dialog and encoders | `lib/export/` |
| Login and accounts | `lib/auth/`, `lib/cloud/` |
