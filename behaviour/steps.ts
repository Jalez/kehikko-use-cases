import { expect } from 'bun:test'
import { defineSteps } from 'kehikot-module-protocol/testing/gherkin'

import { ASK, answer } from '../doors.ts'
import type { Reading } from '../read.ts'
import { cleanProjects, repository, treeAnswer } from '../test/project.ts'

const feature = (space: string, title: string) =>
  `@space:${space}\nFeature: ${space}\n  Scenario: ${title}\n    Given a customer\n    When they visit\n    Then they see their account\n`

export class World {
  before = ASK.options
  project = ''
  text = ''
  reading!: Reading

  async end() {
    ASK.options = this.before
    cleanProjects()
  }
}

export const steps = defineSteps<World>(define => {
  define('the project has login and billing scenarios and a broken file', w => {
    w.project = repository({
      'features/login.feature': feature('login', 'Sign in'),
      'features/billing.feature': feature('billing', 'Pay a bill'),
      'features/broken.feature': 'nonsense\n',
    })
    ASK.options = {
      env: { KEHIKOT_ORIGINS: 'http://127.0.0.1:1' },
      fetch: (async (input: string, init?: RequestInit) => {
        const url = new URL(input)
        if (url.pathname === '/host/is-project') {
          return Response.json({ ok: true, project: url.searchParams.get('path') === w.project, path: w.project })
        }
        const { method } = JSON.parse(String(init?.body))
        if (method === 'spaces.tree') return Response.json({ ok: true, data: treeAnswer({ login: {}, billing: {} }) })
        if (method === 'checkouts.list') return Response.json({ ok: true, data: { checkouts: [] } })
        throw new Error(method)
      }) as typeof fetch,
    }
  })
  define('the agent asks for {string}', async (w, space) => {
    const reply = await answer('POST', '/mcp', new URLSearchParams(), {
      jsonrpc: '2.0', id: 1, method: 'tools/call',
      params: { name: 'read_features', arguments: { project: w.project, space } },
    }, null)
    const { result } = reply!.body as { result: { isError?: boolean; content: { text: string }[] } }
    expect(result.isError).not.toBe(true)
    w.text = result.content[0]!.text
  })
  define('the answer includes {string} and excludes {string}', (w, mine, other) => {
    expect(w.text).toContain('Scenario: ' + mine)
    expect(w.text).not.toContain('Scenario: ' + other)
  })
  define('I open the project', async w => {
    const query = new URLSearchParams({ projectPath: w.project })
    const reply = await answer('GET', '/api/use-cases', query, null, null)
    expect(reply?.status).toBe(200)
    w.reading = (reply!.body as { reading: Reading }).reading
  })
  define('both features are listed and the broken file is reported separately', w => {
    expect(Object.keys(w.reading.features).sort()).toEqual(['features/billing.feature', 'features/login.feature'])
    expect(w.reading.problems.map(problem => problem.path)).toEqual(['features/broken.feature'])
  })
})
