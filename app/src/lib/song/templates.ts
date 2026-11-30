// The song templates offered when the app starts and by New: every *.litedaw.json file in
// src/templates. They're ordinary song files, so they load through parseSong
// like any opened file and get fresh IDs each time.
//
// Vite bundles the files into the app as text when it builds, so a template
// loads instantly and can't fail to download. To add a template, add a file to
// that folder; its name in the list comes from the file name.

import type { Song } from './song'
import { parseSong, SONG_FILE_EXTENSION } from './songFile'

export interface Template {
  name: string
  /** The song file's text. */
  text: string
}

/** The template that's an empty song. It's always listed first, and the app starts with it. */
export const BLANK_TEMPLATE_NAME = 'Blank'

const files = import.meta.glob<string>('../../templates/*.litedaw.json', {
  query: '?raw',
  import: 'default',
  eager: true,
})

/** A template's name from its file path: "templates/lo-fi_beat.litedaw.json" is "Lo fi beat". */
export function templateName(path: string): string {
  const words = path.split('/').pop()!.slice(0, -SONG_FILE_EXTENSION.length).replace(/[-_]+/g, ' ').trim()
  return words.charAt(0).toUpperCase() + words.slice(1)
}

export const TEMPLATES: Template[] = Object.entries(files)
  .map(([path, text]) => ({ name: templateName(path), text }))
  .sort((a, b) => {
    if (a.name === BLANK_TEMPLATE_NAME) return -1
    if (b.name === BLANK_TEMPLATE_NAME) return 1
    return a.name.localeCompare(b.name)
  })

/** Reads a template into a new song. Throws `SongFileError` if its file isn't a valid song. */
export const loadTemplate = (template: Template): Song => parseSong(template.text)

/** A new empty song, from the Blank template: one track and one pattern with no notes. */
export function createBlankSong(): Song {
  const blank = TEMPLATES.find((t) => t.name === BLANK_TEMPLATE_NAME)
  if (!blank) throw new Error(`There is no ${BLANK_TEMPLATE_NAME} template in src/templates.`)
  return loadTemplate(blank)
}
