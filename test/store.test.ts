import { afterAll, describe, expect, test } from 'bun:test'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { NOTE_MAX, editNotes, readNotes, type TreeAt } from '../store.ts'

const home = mkdtempSync(join(tmpdir(), 'kehikko-example-store-'))
afterAll(() => rmSync(home, { recursive: true, force: true }))

function project(name: string): string {
  const dir = join(home, name)
  mkdirSync(dir, { recursive: true })
  return dir
}

describe('the store', () => {
  test('notes are kept inside the project, under .kehikot/example/', () => {
    const dir = project('round-trip')
    expect(readNotes(dir)).toEqual({ ok: true, value: [] })
    const added = editNotes(dir, { op: 'add', text: 'one', epic: 'e', parts: [] })
    expect(added.ok).toBe(true)
    expect(existsSync(join(dir, '.kehikot', 'example', 'notes.json'))).toBe(true)
    const id = added.ok ? added.value[0]!.id : ''
    expect(editNotes(dir, { op: 'done', id, done: true }).ok).toBe(true)
    expect(readNotes(dir).ok && readNotes(dir)).toMatchObject({ value: [{ text: 'one', done: true }] })
    expect(editNotes(dir, { op: 'remove', id }).ok).toBe(true)
    expect(readNotes(dir)).toEqual({ ok: true, value: [] })
  })

  test('with no project there is nowhere to read or write', () => {
    expect(readNotes(null).ok).toBe(false)
    expect(editNotes(null, { op: 'add', text: 'x', epic: null, parts: [] }).ok).toBe(false)
    expect(editNotes('relative/path', { op: 'add', text: 'x', epic: null, parts: [] }).ok).toBe(false)
  })

  test('an empty or overlong note is refused, not clipped', () => {
    const dir = project('bounds')
    expect(editNotes(dir, { op: 'add', text: '   ', epic: null, parts: [] }).ok).toBe(false)
    expect(editNotes(dir, { op: 'add', text: 'x'.repeat(NOTE_MAX + 1), epic: null, parts: [] }).ok).toBe(false)
  })

  test('a .kehikot that points out of the project is refused', () => {
    const dir = project('escaping')
    const elsewhere = project('elsewhere')
    symlinkSync(elsewhere, join(dir, '.kehikot'))
    expect(editNotes(dir, { op: 'add', text: 'x', epic: null, parts: [] }).ok).toBe(false)
    expect(existsSync(join(elsewhere, 'example'))).toBe(false)
  })
})

/** A project the host has moved to the tree: Root's switch and a folder for each space, as the host makes them. */
function onTree(name: string, spaces: string[][]): string {
  const dir = project(name)
  mkdirSync(join(dir, '.kehikot', 'modules', 'host'), { recursive: true })
  writeFileSync(join(dir, '.kehikot', 'modules', 'host', 'space.json'), '{}')
  for (const ids of spaces) mkdirSync(join(dir, '.kehikot', ...ids.flatMap((id) => ['spaces', id])), { recursive: true })
  return dir
}
const tree: TreeAt['tree'] = [
  { id: 'auth', name: 'Auth', children: [{ id: 'login', name: 'Login', children: [] }] },
  { id: 'billing', name: 'Billing', children: [] },
]

describe('on the tree of spaces', () => {
  test('the flat file moves once: each epic into the space that holds it now, the rest to Root, the old file kept', () => {
    const dir = project('moving')
    const flat = editNotes(dir, { op: 'add', text: 'auth one', epic: 'auth', parts: ['login'] })
    editNotes(dir, { op: 'add', text: 'project wide', epic: null, parts: [] })
    editNotes(dir, { op: 'add', text: 'gone epic', epic: 'retired', parts: [] })
    editNotes(dir, { op: 'add', text: 'moved epic', epic: 'billing', parts: [] })
    expect(flat.ok).toBe(true)
    const old = readFileSync(join(dir, '.kehikot', 'example', 'notes.json'), 'utf8')
    onTree('moving', [['auth'], ['auth', 'login'], ['auth', 'billing']])
    /* Billing was moved under Auth: holds says so, and its notes follow. */
    const at: TreeAt = {
      tree: [{ id: 'auth', name: 'Auth', children: [{ id: 'login', name: 'Login', children: [] }, { id: 'billing', name: 'Billing', children: [] }] }],
      holds: [{ epic: 'billing', path: ['auth', 'billing'] }],
      space: [],
    }
    const read = readNotes(dir, at)
    expect(read.ok && read.value.map((note) => note.text).sort()).toEqual(['auth one', 'gone epic', 'moved epic', 'project wide'])
    const inFile = (...ids: string[]) =>
      (JSON.parse(readFileSync(join(dir, '.kehikot', ...ids.flatMap((id) => ['spaces', id]), 'modules', 'example', 'notes.json'), 'utf8')) as { notes: { text: string }[] }).notes.map((note) => note.text)
    expect(inFile('auth')).toEqual(['auth one'])
    expect(inFile('auth', 'billing')).toEqual(['moved epic'])
    expect(inFile().sort()).toEqual(['gone epic', 'project wide'])
    expect(existsSync(join(dir, '.kehikot', 'modules', 'example', 'moved.json'))).toBe(true)
    expect(readFileSync(join(dir, '.kehikot', 'example', 'notes.json'), 'utf8')).toBe(old)
  })

  test('a note is written in the space the person is in, and finished and removed where it is kept', () => {
    const dir = onTree('writing', [['auth'], ['auth', 'login'], ['billing']])
    const at = (space: string[]): TreeAt => ({ tree, holds: [], space })
    const added = editNotes(dir, { op: 'add', text: 'deep', epic: 'auth', parts: ['login'] }, at(['auth', 'login']))
    expect(added.ok).toBe(true)
    const file = join(dir, '.kehikot', 'spaces', 'auth', 'spaces', 'login', 'modules', 'example', 'notes.json')
    expect(existsSync(file)).toBe(true)
    const id = added.ok ? added.value[0]!.id : ''
    expect((JSON.parse(readFileSync(file, 'utf8')) as { notes: { id: string }[] }).notes[0]!.id).toBe(id)
    editNotes(dir, { op: 'add', text: 'root', epic: null, parts: [] }, at([]))
    expect(editNotes(dir, { op: 'done', id, done: true }, at([])).ok).toBe(true)
    expect(readNotes(dir, at([]))).toMatchObject({ ok: true, value: [{ text: 'root' }, { text: 'deep', done: true }] })
    expect(editNotes(dir, { op: 'remove', id }, at(['billing'])).ok).toBe(true)
    expect((JSON.parse(readFileSync(file, 'utf8')) as { notes: unknown[] }).notes).toEqual([])
  })

  test('without the tree from the host, or into a space with no folder, nothing is written', () => {
    const dir = onTree('refusing', [['auth']])
    expect(readNotes(dir, null).ok).toBe(false)
    expect(editNotes(dir, { op: 'add', text: 'x', epic: null, parts: [] }, null).ok).toBe(false)
    const missing = editNotes(dir, { op: 'add', text: 'x', epic: 'billing', parts: [] }, { tree, holds: [], space: ['billing'] })
    expect(missing.ok).toBe(false)
    expect(existsSync(join(dir, '.kehikot', 'spaces', 'billing'))).toBe(false)
  })
})
