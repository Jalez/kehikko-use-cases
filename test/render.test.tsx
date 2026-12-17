import { afterEach, describe, expect, test } from 'bun:test'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'

import { contextSchema, type Passage } from 'kehikot-module-protocol'

import { link } from '../link.ts'
import { parseFeature } from '../gherkin.ts'
import type { Reading } from '../read.ts'
import { Screen } from '../src/app.tsx'
import type { Api } from '../src/wire/api.ts'
import type { Host } from '../src/wire/use-kehikot.ts'
import { tree } from './project.ts'

afterEach(cleanup)

const at = (ids: string[], picked: string[] = []) =>
  contextSchema.parse({ projectPath: '/work/shop', space: ids.length ? { id: ids.at(-1), name: ids.at(-1), path: ids.map((id) => ({ id, name: id })), picked } : null })

function host(ids: string[] = ['auth'], over: Partial<Host> = {}): Host {
  return { where: 'hosted', projectPath: '/work/shop', context: at(ids), visible: true, point: () => {}, ...over }
}

function reading(files: Record<string, string>, over: Partial<Reading> = {}): Reading {
  const spaces = tree({ auth: { login: {}, admin: {} }, shop: {} })
  const features = Object.fromEntries(Object.entries(files).map(([path, text]) => {
    const parsed = parseFeature(text)
    if (!parsed.ok || !parsed.feature) throw new Error(path)
    return [path, parsed.feature]
  }))
  return {
    tree: spaces, root: '/work/shop', copy: { kind: 'project', dir: '/work/shop', ref: null }, rule: 'git', features, defaults: [], problems: [], settingsProblem: null,
    ...link(Object.entries(features).map(([path, feature]) => ({ path, feature, home: null })), spaces),
    ...over,
  }
}
const api = (one: Reading): Api => ({ read: () => Promise.resolve(one), follow: () => () => {} })

const FILES = {
  'a.feature': '@space:auth\nFeature: Signing in\n  Scenario: With <b>a</b> password\n    Given Sam has an account\n  @journey:auth/reset\n  Scenario: Reset\n    Given x\n',
  'b.feature': 'Feature: Export\n  @space:login\n  Scenario: Below\n    Given x\n  @space:auth\n  Scenario: Beside\n    Given x\n  Scenario: Nowhere\n    Given x\n',
}
const press = (name: string | RegExp) => fireEvent.click(screen.getByRole('button', { name }))

describe('the page', () => {
  test('opens the space\'s own file; a scenario\'s steps are one press away, drawn as text', async () => {
    render(<Screen host={host()} api={api(reading(FILES))} />)
    await waitFor(() => screen.getByText('With <b>a</b> password'))
    expect(screen.queryByText('Sam has an account')).toBeNull()
    press(/password/)
    expect(screen.getByText('Sam has an account')).toBeDefined()
    expect(screen.getByRole('button', { name: /^Reset/ }).textContent).toContain('reset')
    expect(screen.getByText('From the project folder')).toBeDefined()
  })

  test('other files follow, and sub-spaces are folded with what they hold', async () => {
    render(<Screen host={host()} api={api(reading(FILES))} />)
    await waitFor(() => screen.getByText('Also in other files'))
    expect(screen.queryByText('Beside')).toBeNull()
    press(/^Export/)
    expect(screen.getByText('Beside')).toBeDefined()
    expect(screen.queryByText('Below')).toBeNull()
    expect(screen.getByRole('button', { name: /^Login/ }).textContent).toContain('1 scenario')
    expect(screen.queryByText('Admin')).toBeNull()
  })

  test('with sub-spaces picked, only those', async () => {
    render(<Screen host={host([], { context: at(['auth'], ['login']) })} api={api(reading(FILES))} />)
    await waitFor(() => screen.getByRole('button', { name: /^Login/ }))
    expect(screen.queryByText('Signing in')).toBeNull()
  })

  test('Root shows every space, then what is linked to none and the tags that name none', async () => {
    const files = { ...FILES, 'c.feature': '@space:gone\nFeature: Lost\n' }
    render(<Screen host={host([])} api={api(reading(files))} />)
    await waitFor(() => screen.getByText('Not linked to a space'))
    expect(screen.getByRole('button', { name: /^Auth/ }).textContent).toContain('4 scenarios')
    expect(screen.getByText('Lost')).toBeDefined()
    expect(screen.getByText('Tags that name no space')).toBeDefined()
  })

  test('the foot says how files without a tag were linked, and a file that fits two spaces says why it is not', async () => {
    const files = { 'x/login.feature': 'Feature: One\n', 'shop/admin.feature': 'Feature: Two\n' }
    render(<Screen host={host([])} api={api(reading(files))} />)
    await waitFor(() => screen.getByText('Files are linked to spaces where a folder, a file name or a title is the space’s name. They follow no one pattern.'))
    expect(screen.getByText('shop/admin.feature: It fits more than one space: Auth › Admin by its file name, Shop by its folder.')).toBeDefined()
    cleanup()
    render(<Screen host={host()} api={api(reading(FILES))} />)
    await waitFor(() => screen.getByText('Signing in'))
    expect(screen.queryByText(/Files are linked/)).toBeNull()
  })

  test('a space with none says so, and names no other space', async () => {
    render(<Screen host={host(['shop'])} api={api(reading(FILES))} />)
    await waitFor(() => screen.getByText('No use cases for this space.'))
    expect(screen.queryByText('Not linked to a space')).toBeNull()
  })

  test('a file that does not parse is named with its line; the others still show', async () => {
    render(<Screen host={host()} api={api(reading(FILES, { problems: [{ path: 'x.feature', line: 4, why: 'expected a step' }] }))} />)
    await waitFor(() => screen.getByText('x.feature, line 4'))
    expect(screen.getByText('Signing in')).toBeDefined()
  })

  test('pressing a scenario\'s file line points the canvas at it', async () => {
    const pointed: (Passage | null)[] = []
    render(<Screen host={host(['auth'], { point: (one) => void pointed.push(one) })} api={api(reading(FILES))} />)
    await waitFor(() => screen.getByText('Reset'))
    press(/^Reset/)
    press('a.feature:6')
    expect(pointed[0]).toMatchObject({ path: '/work/shop/a.feature', quoted: 'Scenario: Reset' })
    const { from, to } = pointed[0]!
    expect(Buffer.from(FILES['a.feature']).subarray(from!, to!).toString()).toBe('Scenario: Reset')
  })

  test('from a branch that is not checked out, the line is said and not pressed', async () => {
    render(<Screen host={host()} api={api(reading(FILES, { copy: { kind: 'branch', dir: '/work/shop', ref: 'origin/main' } }))} />)
    await waitFor(() => screen.getByText('Reset'))
    press(/^Reset/)
    expect(screen.getByText('a.feature:6').tagName).toBe('P')
    expect(screen.getByText(/the branch origin\/main/)).toBeDefined()
  })

  test('a failed reading is said, and a space switched to never shows the last one\'s files', async () => {
    const answers: Record<string, () => Promise<Reading>> = { auth: () => Promise.resolve(reading(FILES)), shop: () => Promise.reject(new Error('Kehikot is not answering.')) }
    const one: Api = { read: (_, ids) => answers[ids.join('/')]!(), follow: () => () => {} }
    const { rerender } = render(<Screen host={host()} api={one} />)
    await waitFor(() => screen.getByText('Signing in'))
    rerender(<Screen host={host(['shop'])} api={one} />)
    expect(screen.queryByText('Signing in')).toBeNull()
    await waitFor(() => screen.getByText('Kehikot is not answering.'))
  })

  test('each not-ready moment is the shared cover', () => {
    for (const [where, state] of [['listening', 'waiting'], ['unhosted', 'unhosted'], ['hosted', 'no-project']] as const) {
      const { container } = render(<Screen host={host([], { where, projectPath: null, context: null })} api={api(reading({}))} />)
      expect(container.querySelector('[data-cover]')?.getAttribute('data-cover')).toBe(state)
      cleanup()
    }
  })
})
