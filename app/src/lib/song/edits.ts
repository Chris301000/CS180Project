// Note edits. Every change to a pattern's notes goes through these functions.
// Each returns a new Pattern and leaves the old one untouched, which is what
// makes undo a matter of keeping the old songs around (see history.ts). An
// edit that changes nothing returns the same pattern, so it never becomes an
// empty undo step.
//
// They work on one pattern, not the whole song, so the piano roll only needs
// the pattern it's editing; replacePattern puts the result back into the song.

import { clampPitch } from './coords'
import { ticksPerBar, type Note, type Pattern, type Song, type Track } from './song'

export const MIN_DURATION = 1

/** Keeps a note's pitch in MIDI range and its start and end inside the pattern. */
export function clampNote(note: Note, pattern: Pick<Pattern, 'length'>): Note {
  const duration = Math.max(MIN_DURATION, Math.min(note.duration, pattern.length))
  const start = Math.max(0, Math.min(note.start, pattern.length - duration))
  return { ...note, pitch: clampPitch(note.pitch), start, duration }
}

export function addNote(pattern: Pattern, note: Note): Pattern {
  return { ...pattern, notes: [...pattern.notes, clampNote(note, pattern)] }
}

export function removeNotes(pattern: Pattern, ids: Iterable<string>): Pattern {
  const remove = new Set(ids)
  const notes = pattern.notes.filter((n) => !remove.has(n.id))
  return notes.length === pattern.notes.length ? pattern : { ...pattern, notes }
}

export function updateNote(pattern: Pattern, id: string, changes: Partial<Omit<Note, 'id'>>): Pattern {
  const current = pattern.notes.find((n) => n.id === id)
  if (!current) return pattern
  const next = clampNote({ ...current, ...changes }, pattern)
  const changed = (Object.keys(next) as (keyof Note)[]).some((key) => next[key] !== current[key])
  if (!changed) return pattern
  return { ...pattern, notes: pattern.notes.map((n) => (n === current ? next : n)) }
}

/** The note covering `tick` on row `pitch`. Later notes are drawn on top, so they win. */
export function noteAt(pattern: Pattern, tick: number, pitch: number): Note | undefined {
  return pattern.notes.findLast((n) => n.pitch === pitch && tick >= n.start && tick < n.start + n.duration)
}

// Song-level edits: tracks, patterns and length.

export const addTrack = (song: Song, track: Track): Song => ({ ...song, tracks: [...song.tracks, track] })

export const addPattern = (song: Song, pattern: Pattern): Song => ({ ...song, patterns: [...song.patterns, pattern] })

/** Removes a track and the clips on it. The patterns they played stay. */
export function removeTrack(song: Song, id: string): Song {
  const tracks = song.tracks.filter((t) => t.id !== id)
  if (tracks.length === song.tracks.length) return song
  return { ...song, tracks, clips: song.clips.filter((c) => c.trackId !== id) }
}

/** Removes a pattern and every clip that plays it. */
export function removePattern(song: Song, id: string): Song {
  const patterns = song.patterns.filter((p) => p.id !== id)
  if (patterns.length === song.patterns.length) return song
  return { ...song, patterns, clips: song.clips.filter((c) => c.patternId !== id) }
}

/** Renames the item with this id. Returns the same list if the name is blank or unchanged. */
function renameIn<T extends { id: string; name: string }>(items: T[], id: string, name: string): T[] {
  const trimmed = name.trim()
  const index = items.findIndex((item) => item.id === id)
  if (index === -1 || !trimmed || items[index].name === trimmed) return items
  return items.with(index, { ...items[index], name: trimmed })
}

export function renameTrack(song: Song, id: string, name: string): Song {
  const tracks = renameIn(song.tracks, id, name)
  return tracks === song.tracks ? song : { ...song, tracks }
}

export function renamePattern(song: Song, id: string, name: string): Song {
  const patterns = renameIn(song.patterns, id, name)
  return patterns === song.patterns ? song : { ...song, patterns }
}

/**
 * A name for a new item, like "Track 3". Starts from the count, and goes up
 * if that's taken, which happens once one in the middle has been deleted.
 */
export function nextName(prefix: string, items: { name: string }[]): string {
  const taken = new Set(items.map((item) => item.name))
  let n = items.length + 1
  while (taken.has(`${prefix} ${n}`)) n++
  return `${prefix} ${n}`
}

/**
 * Changes the song's length in bars. It can't get shorter than the end of the
 * last clip, so shortening never moves or cuts clips.
 */
export function setBars(song: Song, bars: number): Song {
  const lastClipEnd = Math.max(0, ...song.clips.map((c) => c.start + c.length))
  const minBars = Math.max(1, Math.ceil(lastClipEnd / ticksPerBar(song)))
  const next = Math.max(minBars, Math.round(bars) || minBars)
  return next === song.bars ? song : { ...song, bars: next }
}

/** Swaps in an edited pattern (matched by id). Returns the same song if nothing changed. */
export function replacePattern(song: Song, pattern: Pattern): Song {
  const index = song.patterns.findIndex((p) => p.id === pattern.id)
  if (index === -1 || song.patterns[index] === pattern) return song
  return { ...song, patterns: song.patterns.with(index, pattern) }
}
