import { afterAll, describe, expect, test } from 'bun:test'
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'

import { defaultFiles, readSettings, writeSetting } from '../store.ts'
import { ON_TREE, cleanProjects, project, tree, write } from './project.ts'

afterAll(cleanProjects)

const FILE = '.kehikot/modules/use-cases/settings.json'

describe('the settings', () => {
  test('are kept in Root\'s folder, with what another version wrote there', () => {
    const dir = project({ ...ON_TREE, [FILE]: '{"later":true}' })
    expect(writeSetting(dir, 'featureFiles', ['docs/*.feature'])).toBeNull()
    expect(JSON.parse(readFileSync(join(dir, FILE), 'utf8'))).toEqual({ later: true, featureFiles: ['docs/*.feature'] })
    expect(readSettings(dir).values.featureFiles).toEqual(['docs/*.feature'])
  })

  test('a path out of the project is refused', () => {
    const dir = project(ON_TREE)
    expect(writeSetting(dir, 'featureFiles', ['../other/*.feature'])).toContain('outside the project')
    expect(writeSetting(dir, 'featureFiles', ['/etc/*.feature'])).toContain('outside the project')
    expect(existsSync(join(dir, FILE))).toBe(false)
  })

  test('a file that does not read is never written over', () => {
    const dir = project({ ...ON_TREE, [FILE]: '{' })
    expect(readSettings(dir).problem).toBeDefined()
    expect(writeSetting(dir, 'featureFiles', ['a'])).toContain('could not be read')
    expect(readFileSync(join(dir, FILE), 'utf8')).toBe('{')
  })

  test('nothing is written in a project Kehikot has not moved to the tree of spaces', () => {
    const dir = project()
    expect(writeSetting(dir, 'featureFiles', ['a'])).toContain('Open it in Kehikot')
    expect(existsSync(join(dir, '.kehikot'))).toBe(false)
  })
})

test('a space\'s default file is found by its folder, at any depth, Root included', () => {
  const dir = project(ON_TREE)
  write(dir, {
    '.kehikot/modules/use-cases/use-cases.feature': 'Feature: R\n',
    '.kehikot/spaces/auth/spaces/login/modules/use-cases/use-cases.feature': 'Feature: L\n',
  })
  expect(defaultFiles(dir, tree({ auth: { login: {} } })).map((one) => [one.space, one.text])).toEqual([[[], 'Feature: R\n'], [['auth', 'login'], 'Feature: L\n']])
})
