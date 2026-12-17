import { afterAll, afterEach, describe, expect, test } from 'bun:test'

import { SETTINGS_PATH, skillPath, skillTextIssue } from 'kehikot-module-protocol'

import { ASK, MANIFEST, TICKET, answer, servingAt } from '../doors.ts'
import { ID } from '../manifest.ts'
import type { Reading } from '../read.ts'
import { ANSWER_MAX } from '../say.ts'
import { ON_TREE, cleanProjects, repository, treeAnswer } from './project.ts'

const steps = '    Given Sam has an account\n    When Sam signs in\n'
const dir = repository({
  ...ON_TREE,
  'features/auth.feature': `@space:auth\nFeature: Signing in\n  Scenario: With a password\n${steps}  @journey:auth/login\n  Scenario: With a passkey\n${steps}`,
  'features/other.feature': `Feature: Export\n  @journey:auth/reset\n  Scenario: Reset\n${steps}  Scenario: Nobody's\n${steps}`,
  'features/broken.feature': 'nonsense\n',
})
const worktree = repository({ 'features/new.feature': `@space:login\nFeature: From the worktree\n  Scenario: New\n${steps}` })
afterAll(cleanProjects)

/* A host that holds one project, and answers the two questions this module asks it. */
const HOST = {
  env: { KEHIKOT_ORIGINS: 'http://127.0.0.1:1' },
  fetch: (async (input: string | URL | Request, init?: RequestInit) => {
    const url = new URL(String(input))
    if (url.pathname === '/host/is-project') {
      const path = url.searchParams.get('path')
      return Response.json(path === dir ? { ok: true, project: true, path } : { ok: true, project: false })
    }
    if (url.pathname === '/host/server-ask') {
      const { method } = JSON.parse(String(init?.body)) as { method: string }
      if (method === 'spaces.tree') return Response.json({ ok: true, data: treeAnswer({ auth: { login: {} }, shop: {} }) })
      if (method === 'checkouts.list') {
        return Response.json({ ok: true, data: { checkouts: [{ space: ['auth', 'login'], repository: '.', folder: worktree, main: dir, branch: 'space/login', madeAt: 1 }] } })
      }
    }
    return Response.json({ ok: true, place: null })
  }) as typeof fetch,
}
ASK.options = HOST
afterEach(() => void (ASK.options = HOST))

const none = new URLSearchParams()
const get = (projectPath: string, space = '') => answer('GET', '/api/use-cases', new URLSearchParams({ projectPath, space }), null, null)

async function rpc(method: string, params: Record<string, unknown> = {}) {
  const reply = await answer('POST', '/mcp', none, { jsonrpc: '2.0', id: 1, method, params }, null)
  return (reply?.body as { result: { tools?: { name: string; annotations?: { readOnlyHint?: boolean }; inputSchema: { properties: object } }[]; content?: { text: string }[]; isError?: boolean } }).result
}
const read = async (args: Record<string, unknown>) => {
  const result = await rpc('tools/call', { name: 'read_features', arguments: args })
  return { text: result.content![0]!.text, error: result.isError === true }
}

describe('the page\'s door', () => {
  test('answers a project the host holds, and no other folder', async () => {
    const { reading } = (await get(dir))!.body as { reading: Reading }
    expect(Object.keys(reading.features)).toEqual(['features/auth.feature', 'features/other.feature'])
    expect(reading.problems.map((one) => one.path)).toEqual(['features/broken.feature'])
    expect((await get(worktree))?.status).toBe(400)
  })

  test('reads the worktree of the space in view, and of that space only', async () => {
    const at = async (space: string) => ((await get(dir, space))!.body as { reading: Reading }).reading.copy.kind
    expect(await at('auth/login')).toBe('worktree')
    expect(await at('auth')).toBe('project')
  })

  test('says so when Kehikot does not say what the spaces are', async () => {
    ASK.options = { ...HOST, fetch: (async (input: string | URL | Request, init?: RequestInit) => (String(input).includes('server-ask') ? Promise.reject(new Error('gone')) : HOST.fetch(input, init))) as typeof fetch }
    const reply = await get(dir)
    expect(reply?.status).toBe(502)
    expect((reply?.body as { error: string }).error).toContain('did not say which spaces')
  })

  test('the settings door answers what the manifest declares', async () => {
    const reply = await answer('GET', SETTINGS_PATH, new URLSearchParams({ project: dir }), null, TICKET)
    expect((reply?.body as { values: unknown }).values).toEqual({ featureFiles: [] })
  })
})

describe('read_features', () => {
  test('is the one tool, and only reads', async () => {
    const { tools } = await rpc('tools/list')
    expect(tools!.map((one) => [one.name, one.annotations?.readOnlyHint, Object.keys(one.inputSchema.properties)])).toEqual([['read_features', true, ['project', 'space', 'scenario']]])
  })

  test('gives one space\'s scenarios, its own file first, with the step a journey tag names', async () => {
    const { text, error } = await read({ project: dir, space: 'auth' })
    expect(error).toBe(false)
    expect(text).toContain('Feature: Signing in — features/auth.feature:2')
    expect(text.indexOf('Signing in')).toBeLessThan(text.indexOf('Export'))
    expect(text).toContain('Scenario: Reset — line 3 [step: reset; @journey:auth/reset]')
    expect(text).toContain('    Given Sam has an account')
    expect(text).not.toContain('Nobody')
    expect(text).toContain('features/broken.feature:1:')
  })

  test('at Root, also what is not linked to a space', async () => {
    expect((await read({ project: dir, space: '/' })).text).toContain("## Not linked to a space\nFeature: Export — features/other.feature:1")
  })

  test('says how files without a tag were linked, and why one is not', async () => {
    const { saidFeatures } = await import('../say.ts')
    const { readUseCases } = await import('../read.ts')
    const other = repository({ 'x/login.feature': 'Feature: One\n', 'shop/login.feature': 'Feature: Two\n' })
    const { reading } = await readUseCases(other, { tree: treeAnswer({ auth: { login: {} }, shop: {} }).tree, worktree: null })
    const said = saidFeatures(reading, [])
    expect(said).toContain('They follow no one pattern.')
    expect(said).toContain('## Not linked to a space\nIt fits more than one space: Auth › Login by its file name, Shop by its folder.\nFeature: Two')
  })

  test('one scenario by its name, and a space with none, each in a sentence', async () => {
    const one = (await read({ project: dir, space: 'auth', scenario: 'Reset' })).text
    expect(one).not.toContain('With a password')
    expect((await read({ project: dir, space: 'auth', scenario: 'Gone' })).text).toContain('has no scenario called "Gone"')
    expect((await read({ project: dir, space: 'shop' })).text).toContain('Shop (shop) has no use cases.')
  })

  test('refuses a space or a project that is not there', async () => {
    expect((await read({ project: dir, space: 'gone' })).error).toBe(true)
    expect((await read({ project: '/not/a/project' })).error).toBe(true)
    expect((await read({})).error).toBe(true)
  })

  test('a long answer gives the names, inside its bound', async () => {
    const { saidFeatures } = await import('../say.ts')
    const { reading } = (await get(dir, 'auth'))!.body as { reading: Reading }
    const feature = reading.features['features/auth.feature']!
    const long = { ...reading, features: { ...reading.features, 'features/auth.feature': { ...feature, description: 'x'.repeat(ANSWER_MAX) } } }
    const said = saidFeatures(long, ['auth'])
    expect(said).toContain('Too long to give in full')
    expect(said).toContain('Scenario: With a password')
    expect(said).not.toContain('Given Sam')
  })
})

describe('the rest of the doors', () => {
  test('the health check says which module this is; other paths are left or refused', async () => {
    expect(((await answer('GET', '/healthz', none, null, null))?.body as { id: string }).id).toBe(ID)
    expect(await answer('GET', '/src/main.tsx', none, null, null)).toBeNull()
    expect((await answer('GET', '/api/nothing', none, null, null))?.status).toBe(404)
    expect((await answer('GET', '/mcp', none, null, null))?.status).toBe(405)
  })

  test('each skill is served at its path, with the origin filled in and a text a host accepts', async () => {
    servingAt('http://127.0.0.1:9520')
    for (const skill of MANIFEST.declares.skills ?? []) {
      const reply = await answer('GET', skillPath(skill.name), none, null, null)
      const text = reply?.raw?.bytes as string
      expect(skillTextIssue(text, skill.name)).toBeNull()
      expect(text).toContain('http://127.0.0.1:9520')
      expect(text).toContain(`[skill ${skill.version}]`)
    }
  })
})
