# GRWBY

Make music in your browser. GRWBY is a lightweight digital audio workstation
(DAW), inspired by FL Studio: write patterns in a piano roll, arrange them in a
playlist, and give each one its own synth.

Built for CS 180, Software Engineering.

<!-- Add a screenshot here, e.g. docs/images/screenshot.png:
![The playlist, piano roll and instrument windows](docs/images/screenshot.png)
-->

## Features

- **Playlist:** place patterns on tracks as clips, then move, trim and layer them.
- **Piano roll:** draw, move, resize and erase a pattern's notes, with snapping.
- **Instruments:** each pattern has its own synth and volume. Choose the Simple
  synth, the FM synth, or an approved [Web Audio Module](https://www.webaudiomodules.com/)
  (WAM) plugin with its own interface.
- **Floating windows:** move, resize, maximize and zoom each one separately.
- **Undo and redo** for every edit to a song, including knob turns.
- **Templates:** start from a blank or demo song.
- **Accounts:** sign up to save songs online, or continue as a guest and save
  them as files.
- **Export** as JSON (to edit again), MP3 or WAV.

## Requirements

- **[Node.js](https://nodejs.org/)** 20.19 or newer in the 20 series, or 22.12 or
  newer. npm comes with it.
- **[Git](https://git-scm.com/)**
- **A current desktop browser.** GRWBY is developed and tested in Chrome. Other
  browsers may work, but haven't been checked.
- **A [Supabase](https://supabase.com/) project,** only for accounts. Guest mode
  works without one.

## Getting started

1. Get the code and install its packages:

   ```bash
   git clone https://github.com/Chris301000/CS180Project.git
   cd CS180Project/app
   npm ci
   ```

2. Create your settings file:

   ```bash
   cp .env.example .env.local
   ```

   In the Windows Command Prompt, use `copy` instead of `cp`. The app won't start
   without this file. The values in it are placeholders, which are enough for
   guest mode. For accounts, see [Setting up accounts](#setting-up-accounts).

3. Start the app:

   ```bash
   npm run dev
   ```

4. Open <http://localhost:5173> and choose **Continue as guest**.

Run `npm ci` again after pulling changes that touch `package-lock.json`.

### Setting up accounts

Put your Supabase project's values in `app/.env.local`, then restart the dev
server. They're in Supabase under **Project Settings → API Keys**.

| Variable | Value |
| --- | --- |
| `VITE_SUPABASE_URL` | The project's URL, `https://<project>.supabase.co` |
| `VITE_SUPABASE_KEY` | The **publishable** key, `sb_publishable_...` |

Never use a secret or `service_role` key here. Everything starting with `VITE_` is
built into the site, where anyone can read it. `.env.local` is ignored by Git.

Team members can ask Christopher for the shared project's values. To use a project
of your own, turn on email sign-in and create what the app expects:

| Needed | Details |
| --- | --- |
| `songs` table | `id`, `name`, `data` (JSON), `updated_at`, and `user_id` defaulting to `auth.uid()` |
| Row Level Security on `songs` | Users can only read and change their own rows. The app relies on this and adds no checks of its own. |
| `profiles` table | `id` (the user's id) and a unique `username` |
| `handle_new_user()` trigger | On sign-up, copies `username` from the user's metadata into `profiles` |

The SQL that creates these isn't in the repository yet.

## Making a song

1. Pick **Demo** or **Blank** in the startup dialog.
2. Click **+ Pattern**, and click in the piano roll to add notes.
3. Drag the pattern from the list onto a track in the playlist.
4. Press **Instrument** to choose its synth and turn its knobs.
5. Press Space to play, then **Export** when you're done.

### Controls

| Keys or mouse | What it does |
| --- | --- |
| Space | Play or pause |
| Ctrl/Cmd+Z, Ctrl/Cmd+Shift+Z | Undo, redo |
| Ctrl/Cmd+S, Ctrl/Cmd+O | Save, open |
| Alt+N | New project |
| F5, F7, F8 | Show or hide the playlist, piano roll or instrument |
| Ctrl+wheel | Zoom the playlist or piano roll |
| Hold Alt while dragging | Ignore the snap setting |
| Right-click a note or clip | Erase it (drag to erase more) |
| Right-click a pattern or track name | Rename or delete it |
| Double-click a pattern or clip | Open it in the piano roll |
| Delete | Delete the selected note or clip |
| Double-click a knob | Reset it |

## Development

Run these in `app/`:

| Command | What it does |
| --- | --- |
| `npm run dev` | Start the dev server |
| `npm test` | Run the tests |
| `npm run check` | Check the types |
| `npm run build` | Build the site into `app/dist` |
| `npm run preview` | Serve that build locally |

GRWBY is written in TypeScript with [Svelte 5](https://svelte.dev/) and
[Vite](https://vite.dev/), makes sound with the Web Audio API, stores accounts and
songs in Supabase, and is tested with [Vitest](https://vitest.dev/).

```
app/src/
  main.ts, App.svelte   Starting point, and the window that ties everything together
  lib/song/             Songs: data, edits, undo, files, templates, playback position
  lib/audio/            Sound: scheduling, synths, plugins, rendering for export
  lib/playlist/         The playlist
  lib/pianoroll/        The piano roll
  lib/instruments/      Synth settings, their editors, and the approved plugins
  lib/export/           The export dialog, and the MP3 and WAV writers
  lib/auth/, lib/cloud/ Logging in, and songs saved to an account
  lib/ui/               Shared windows, menus and knobs
  templates/            Template songs
docs/architecture.md    How it fits together, and the rules to keep
```

Read [docs/architecture.md](docs/architecture.md) before making larger changes.

### Contributing

1. Pick or open an [issue](https://github.com/Chris301000/CS180Project/issues).
2. Make a branch from `main`, and add tests for your change.
3. Check that `npm run check` and `npm test` pass.
4. Open a pull request into `main`. Write `Closes #<issue>` in its description to
   close the issue when it's merged.

### Requesting a plugin

Plugins run as code inside the app, so only reviewed ones load. To ask for one,
[open an issue](https://github.com/Chris301000/CS180Project/issues/new?template=wam-request.yml)
with the WAM plugin form. Approved plugins are listed in
[definitions.ts](app/src/lib/instruments/definitions.ts).

## Known limitations

- The tempo can't be changed in the app yet.
- Plugins load from their own sites, so they need an internet connection.
- Songs with plugins export to audio in real time. Others export almost instantly.
- Audio export is limited to songs of 20 minutes.
- A guest's song is lost on reload unless it's saved to a file.

Planned work is in the [issues](https://github.com/Chris301000/CS180Project/issues).

## License

[MIT](LICENSE). See [everyone who has contributed](https://github.com/Chris301000/CS180Project/graphs/contributors).
