import { randomUUID } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, realpathSync, renameSync, statSync, writeFileSync } from 'node:fs'
import { isAbsolute } from 'node:path'

import {
  LIMITS,
  flatten,
  kehikotDir,
  moduleDir,
  moduleFile,
  nodeOf,
  rooted,
  spaceIdsOf,
  spaceOfHeld,
  within,
  type SpaceHold,
  type SpaceLike,
  type SpaceNode,
} from 'kehikot-module-protocol'
import { copyIntoTree, ensureModuleDir, movedIntoTree, projectOnTree } from 'kehikot-module-protocol/serve'

import { ID } from './manifest.ts'

/**
 * This module's material, kept inside the project it is about. Once the host has
 * moved the project's `.kehikot` to the tree of spaces, each space keeps its own
 * notes, `<space>/modules/example/notes.json` (Root's in `.kehikot/modules/example/`),
 * and a space reads its whole subtree: Root reads every note. Before that, and in a
 * project an older host keeps, it is the one flat file, `<project>/.kehikot/example/notes.json`.
 * The first read on the tree moves the flat file into it, once (`moveIntoTree`).
 *
 * The folder and the join are the protocol's (`moduleDir`, `moduleFile`), so every
 * module agrees on where data lives, and `bun test` checks nothing here builds a
 * path of its own (test/storage-boundary.test.ts). There is no default project:
 * with none, every read is empty and every write refused, because a guessed
 * folder is one where work is written and never seen again.
 *
 * Both sides are realpath'd before the containment check, so a `.kehikot` that
 * is a symlink out of the project is refused rather than followed.
 */
export const FILE = 'notes'

/** One note: what it says, the epic and parts it was written in, and whether it is done. */
export interface Note {
  id: string
  text: string
  /** The epic it belongs to; `null` for the project as a whole. */
  epic: string | null
  /** The ids of the parts picked when it was written. Empty: the whole epic. */
  parts: string[]
  done: boolean
  /** When it was written, as an ISO time. */
  at: string
}

/** What a page may ask of the store. One edit per call. */
export type Edit =
  | { op: 'add'; text: string; epic: string | null; parts: string[] }
  | { op: 'done'; id: string; done: boolean }
  | { op: 'remove'; id: string }

export type Result<T> = { ok: true; value: T } | { ok: false; error: string }

/** A note's text is a line or two, not a document. */
export const NOTE_MAX = 500
/** A project keeps at most this many notes; the oldest done ones are the ones to remove. */
export const NOTES_MAX = 500

const NO_PROJECT = 'Nothing has said which project this is, so there is nowhere to keep anything. Open a project in Kehikot.'
const NO_TREE = 'This project keeps its data in its tree of spaces, and no Kehikot host said what that tree is, so nothing was read or written. Open the project in Kehikot.'

/**
 * The project's tree of spaces as the host answers `spaces.tree` (its `holds` say which space holds each epic now),
 * and the space the person is in: where a new note is filed. Needed only once the project is on the tree.
 */
export interface TreeAt {
  tree: readonly SpaceNode[]
  holds: readonly SpaceHold[]
  space: SpaceLike | null
}

/** Every note kept for one project, oldest first: on the tree, every space's, in the tree's order. */
export function readNotes(projectPath: string | null | undefined, at?: TreeAt | null): Result<Note[]> {
  const root = projectRoot(projectPath)
  if (!root.ok) return root
  if (!projectOnTree(root.value)) return readFile(fileFor(projectPath, false))
  const ready = treeReady(root.value, at)
  if (!ready.ok) return ready
  const all: Note[] = []
  for (const one of spacesOf(ready.value)) {
    const read = readFile(spaceFile(root.value, one, false))
    if (!read.ok) return read
    all.push(...read.value)
  }
  return { ok: true, value: all }
}

/** One file's notes; `[]` when it is not there. */
function readFile(file: Result<string>): Result<Note[]> {
  if (!file.ok) return file
  if (!existsSync(file.value)) return { ok: true, value: [] }
  try {
    const parsed = JSON.parse(readFileSync(file.value, 'utf8')) as { notes?: unknown }
    return { ok: true, value: Array.isArray(parsed.notes) ? parsed.notes.filter(isNote) : [] }
  } catch {
    return { ok: false, error: `${file.value} is not readable JSON. Nothing was changed; fix or remove the file.` }
  }
}

/**
 * Apply one edit and keep the result: every note of the project after it. Written to a temporary file and renamed,
 * so a crash never leaves half a file. On the tree, a new note goes in the space the person is in, and a note is
 * finished or removed in the space whose file holds it.
 */
export function editNotes(projectPath: string | null | undefined, edit: Edit, at?: TreeAt | null): Result<Note[]> {
  const read = readNotes(projectPath, at)
  if (!read.ok) return read
  const next = applied(read.value, edit)
  if (!next.ok) return next
  const root = projectRoot(projectPath)
  if (!root.ok) return root
  if (!projectOnTree(root.value) || !at) {
    const file = fileFor(projectPath, true)
    if (!file.ok) return file
    writeList(file.value, next.value)
    return next
  }
  const ids = edit.op === 'add' ? spaceIdsOf(at.space) : spacesOf(at).find((one) => holds(root.value, one, edit.id))
  if (!ids || !nodeOf(at.tree, ids)) return { ok: false, error: 'That space is not in the tree of spaces any more. Nothing was changed; open it again.' }
  const file = spaceFile(root.value, ids, true)
  if (!file.ok) return file
  const mine = readFile(file)
  if (!mine.ok) return mine
  /* The same note the whole list got (an add's id and time are made once), in this space's file. */
  const kept = edit.op === 'add' ? [...mine.value, next.value.at(-1)!] : applied(mine.value, edit)
  const list = Array.isArray(kept) ? kept : kept.ok ? kept.value : null
  if (!list) return { ok: false, error: 'That note is not here any more.' }
  writeList(file.value, list)
  return next
}

function writeList(file: string, notes: readonly Note[]): void {
  const temporary = `${file}.${process.pid}.tmp`
  writeFileSync(temporary, `${JSON.stringify({ notes }, null, 2)}\n`)
  renameSync(temporary, file)
}

/**
 * The flat file moved into the tree, once: each epic's notes into the space that holds the epic now (`spaceOfHeld`),
 * the project's own and those of an epic no longer in the tree into Root. Through the protocol's one move (staged,
 * read back, switched by `moved.json` last); the flat file is kept for the person to remove.
 */
export function moveIntoTree(projectPath: string | null | undefined, at: TreeAt): Result<null> {
  const root = projectRoot(projectPath)
  if (!root.ok) return root
  if (movedIntoTree(root.value, ID)) return { ok: true, value: null }
  const flat = readFile(fileFor(projectPath, false))
  if (!flat.ok) return flat
  const bySpace = new Map<string, { ids: string[]; notes: Note[] }>()
  for (const note of flat.value) {
    const held = note.epic ? spaceOfHeld(at.holds, note.epic) : null
    const ids = held && nodeOf(at.tree, held) ? held : []
    const key = ids.join('/')
    if (!bySpace.has(key)) bySpace.set(key, { ids, notes: [] })
    bySpace.get(key)!.notes.push(note)
  }
  const from = `${FILE}.json`
  const done = copyIntoTree(root.value, ID, [...bySpace.values()].map((one) => ({
    from,
    text: `${JSON.stringify({ notes: one.notes }, null, 2)}\n`,
    to: { space: one.ids, path: from },
  })))
  return done.outcome === 'refused' ? { ok: false, error: done.why } : { ok: true, value: null }
}

/** On the tree: the host said what it is, and this module's flat file has moved into it. */
function treeReady(root: string, at: TreeAt | null | undefined): Result<TreeAt> {
  if (!at) return { ok: false, error: NO_TREE }
  const moved = moveIntoTree(root, at)
  return moved.ok ? { ok: true, value: at } : moved
}

/** Every space of the project, Root first, in the tree's order: THE walk, from the protocol's subtree core. */
function spacesOf(at: TreeAt): string[][] {
  return flatten(rooted(at.tree)).map((one) => one.node.ids)
}

function holds(root: string, ids: string[], id: string): boolean {
  const read = readFile(spaceFile(root, ids, false))
  return read.ok && read.value.some((note) => note.id === id)
}

/** One space's file, checked to resolve inside the project. `make` makes only this module's folder in a space the host made. */
function spaceFile(root: string, ids: string[], make: boolean): Result<string> {
  if (make) {
    try {
      ensureModuleDir(root, ID, ids)
    } catch (error) {
      return { ok: false, error: `${(error as Error).message} Nothing was changed.` }
    }
  }
  const file = moduleFile(root, ID, FILE, ids)!
  if (existsSync(file)) {
    const out = escapes(root, file)
    if (out) return { ok: false, error: out }
  }
  return { ok: true, value: file }
}

/** The edit, as a pure function of the list. Refused with a sentence, never clipped. */
export function applied(notes: readonly Note[], edit: Edit): Result<Note[]> {
  if (edit.op === 'add') {
    const text = edit.text.trim()
    if (!text) return { ok: false, error: 'A note needs some words.' }
    if (text.length > NOTE_MAX) return { ok: false, error: `A note is at most ${NOTE_MAX} characters; this one is ${text.length}.` }
    if (notes.length >= NOTES_MAX) return { ok: false, error: `This project already keeps ${NOTES_MAX} notes. Remove some done ones first.` }
    const parts = edit.parts.slice(0, LIMITS.PLACE_PARTS)
    return { ok: true, value: [...notes, { id: randomUUID(), text, epic: edit.epic, parts, done: false, at: new Date().toISOString() }] }
  }
  if (!notes.some((note) => note.id === edit.id)) return { ok: false, error: 'That note is not here any more.' }
  if (edit.op === 'done') return { ok: true, value: notes.map((note) => (note.id === edit.id ? { ...note, done: edit.done } : note)) }
  return { ok: true, value: notes.filter((note) => note.id !== edit.id) }
}

function isNote(value: unknown): value is Note {
  const note = value as Partial<Note> | null
  return (
    !!note
    && typeof note.id === 'string'
    && typeof note.text === 'string'
    && (note.epic === null || typeof note.epic === 'string')
    && Array.isArray(note.parts)
    && note.parts.every((part) => typeof part === 'string')
    && typeof note.done === 'boolean'
    && typeof note.at === 'string'
  )
}

/** The data file's path, checked to resolve inside the project. `make` creates the folder first. */
function fileFor(projectPath: string | null | undefined, make: boolean): Result<string> {
  const root = projectRoot(projectPath)
  if (!root.ok) return root
  const dir = moduleDir(root.value, ID)!
  const levels = [kehikotDir(root.value)!, dir]
  /* Checked before making anything, so a folder that escapes is never written into, and again after. */
  const escaped = escapesAny(root.value, levels)
  if (escaped) return { ok: false, error: escaped }
  if (make) {
    mkdirSync(dir, { recursive: true })
    const after = escapesAny(root.value, levels)
    if (after) return { ok: false, error: after }
  }
  const file = moduleFile(root.value, ID, FILE)!
  if (existsSync(file)) {
    const out = escapes(root.value, file)
    if (out) return { ok: false, error: out }
  }
  return { ok: true, value: file }
}

function projectRoot(projectPath: string | null | undefined): Result<string> {
  const raw = typeof projectPath === 'string' ? projectPath.trim() : ''
  if (!raw) return { ok: false, error: NO_PROJECT }
  if (!isAbsolute(raw)) return { ok: false, error: `"${raw}" is not an absolute path.` }
  try {
    const real = realpathSync(raw)
    if (!statSync(real).isDirectory()) return { ok: false, error: `"${raw}" is not a folder.` }
    return { ok: true, value: real }
  } catch {
    return { ok: false, error: `There is no folder at "${raw}" on this computer.` }
  }
}

function escapesAny(root: string, paths: string[]): string | null {
  for (const path of paths) {
    if (!existsSync(path)) continue
    const out = escapes(root, path)
    if (out) return out
  }
  return null
}

function escapes(root: string, child: string): string | null {
  let real: string
  try {
    real = realpathSync(child)
  } catch {
    return `${child} could not be resolved, so nothing is read or written through it.`
  }
  return within(root, real) ? null : `${child} resolves to ${real}, outside the project. Refused rather than followed.`
}
