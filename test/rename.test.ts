import { describe, expect, test } from 'bun:test'

import { rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { freePort, namesFor, renamed } from '../dev/rename.ts'
import { offTheRegistry, unrenamed } from '../dev/template.ts'

describe('bun run rename', () => {
  test('makes every name from the one word typed', () => {
    expect(namesFor('reading-list')).toEqual({ id: 'kehikot.reading-list', pkg: 'kehikko-reading-list', short: 'reading-list', name: 'Reading list', folder: 'reading-list' })
    expect(namesFor('notes', 'My notes').name).toBe('My notes')
    expect(() => namesFor('Reading List')).toThrow()
  })

  test('rewrites the template\'s names and leaves prose that says "example" alone', () => {
    const to = namesFor('reading-list')
    const text = [
      "export const ID = 'kehikot.example'",
      '"name": "kehikko-example"',
      'name: \'Example\',',
      'name: example',
      'allowed-tools: mcp__example__list_notes',
      'Type /example to read them, for example.',
      'kept at <project>/.kehikot/example/notes.json',
      'export const PREFERRED_PORT = 9500',
    ].join('\n')
    expect(renamed(text, to, 9530).split('\n')).toEqual([
      "export const ID = 'kehikot.reading-list'",
      '"name": "kehikko-reading-list"',
      "name: 'Reading list',",
      'name: reading-list',
      'allowed-tools: mcp__reading-list__list_notes',
      'Type /reading-list to read them, for example.',
      'kept at <project>/.kehikot/reading-list/notes.json',
      'export const PREFERRED_PORT = 9530',
    ])
  })

  test('knows a module that was never renamed, which register.ts refuses', async () => {
    expect(unrenamed('kehikot.example')).toBe(true)
    expect(unrenamed(namesFor('reading-list').id)).toBe(false)
    const register = await Bun.file(join(import.meta.dirname, '..', 'register.ts')).text()
    expect(register).toContain('if (unrenamed(ID))')
  })

  test('a start of the unrenamed template registers nowhere real; a named module is left alone', async () => {
    const env: Record<string, string | undefined> = { KEHIKOT_MODULES_DIR: '/the/person/registry' }
    expect(offTheRegistry(namesFor('reading-list').id, env)).toBeNull()
    expect(env.KEHIKOT_MODULES_DIR).toBe('/the/person/registry')
    const dir = offTheRegistry('kehikot.example', env)
    try {
      expect(dir).toStartWith(tmpdir())
      expect(env.KEHIKOT_MODULES_DIR).toBe(dir!)
    } finally {
      if (dir) rmSync(dir, { recursive: true, force: true })
    }
    /* Both starts ask it before they claim a port and register. */
    for (const file of ['vite.config.ts', 'serve.ts']) {
      const text = await Bun.file(join(import.meta.dirname, '..', file)).text()
      const asked = text.indexOf('offTheRegistry(ID)')
      expect([file, asked >= 0 && asked < text.search(/\b(?:serves|run)\(\{/)]).toEqual([file, true])
    }
  })

  test('takes the first free port on the ten-apart grid', () => {
    expect(freePort(new Set([9500, 9510]))).toBe(9520)
  })
})
