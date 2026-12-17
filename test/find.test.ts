import { afterAll, describe, expect, test } from 'bun:test'
import { rmSync, symlinkSync } from 'node:fs'
import { join } from 'node:path'

import { configGlobs, findFeatures, matching } from '../find.ts'
import { cleanProjects, git, project, repository, write } from './project.ts'

afterAll(cleanProjects)

const F = 'Feature: A\n'
const paths = async (dir: string, options = {}) => {
  const found = await findFeatures(dir, options)
  return [found.copy.kind, found.rule, found.files.map((one) => one.path)]
}

describe('where a project keeps its feature files', () => {
  test('every one git knows, committed or not, wherever it is; never an ignored one or one of Kehikot\'s', async () => {
    const dir = repository({ 'features/a.feature': F, '.gitignore': 'out/\n' })
    write(dir, { 'packages/web/tests/b.feature': F, 'out/c.feature': F, '.kehikot/modules/use-cases/use-cases.feature': F })
    expect(await paths(dir)).toEqual(['project', 'git', ['features/a.feature', 'packages/web/tests/b.feature']])
  })

  test('a committed file deleted from the folder is not read', async () => {
    const dir = repository({ 'a.feature': F, 'b.feature': F })
    rmSync(join(dir, 'a.feature'))
    expect((await paths(dir))[2]).toEqual(['b.feature'])
  })

  test('what the runner\'s config names, over the rest', async () => {
    const dir = repository({
      'web/playwright.config.ts': "const testDir = defineBddConfig({\n  features: 'specs/**/*.feature',\n  steps: 'steps/*.ts',\n})\n",
      'web/specs/deep/a.feature': F,
      'old/b.feature': F,
    })
    expect(await paths(dir)).toEqual(['project', 'config', ['web/specs/deep/a.feature']])
  })

  test('a config that names nothing that is there falls through to git', async () => {
    const dir = repository({ 'cucumber.json': '{"default":{"paths":["gone/**/*.feature"]}}', 'a.feature': F })
    expect(await paths(dir)).toEqual(['project', 'git', ['a.feature']])
  })

  test('the person\'s setting wins over a config', async () => {
    const dir = repository({ 'cucumber.json': '{"default":{"paths":["one/*.feature"]}}', 'one/a.feature': F, 'two/b.feature': F })
    expect(await paths(dir, { globs: ['two'] })).toEqual(['project', 'setting', ['two/b.feature']])
  })

  test('outside git, the two usual folders', async () => {
    const dir = project({ 'features/a.feature': F, 'tests/features/x/b.feature': F, 'elsewhere/c.feature': F })
    expect(await paths(dir)).toEqual(['project', 'folders', ['features/a.feature', 'tests/features/x/b.feature']])
  })

  test('a link to a file outside the project is named and not read', async () => {
    const away = project({ 'secret.feature': 'Feature: Secret\n' })
    const dir = repository({ 'a.feature': F })
    symlinkSync(join(away, 'secret.feature'), join(dir, 'b.feature'))
    const found = await findFeatures(dir)
    expect(found.files.map((one) => one.path)).toEqual(['a.feature'])
    expect(found.skipped).toEqual([{ path: 'b.feature', why: 'It is a link to a file outside the project, so it was not read.' }])
  })
})

describe('which copy is read', () => {
  test('the space\'s worktree when it has some, else the project folder', async () => {
    const dir = repository({ 'a.feature': F })
    const worktree = repository({ 'b.feature': F })
    expect((await paths(dir, { worktree }))[0]).toBe('worktree')
    expect((await paths(dir, { worktree: repository({ 'README.md': 'x' }) }))[0]).toBe('project')
    expect((await paths(dir, { worktree: '/not/there' }))[0]).toBe('project')
  })

  test('the base branch, as git has it, when the branch checked out has none', async () => {
    const text = 'Feature: Käyttö\n  Scenario: A\n    Given x\n'
    const dir = repository({ 'tests/a.feature': text, 'tests/b.feature': F, 'package.json': '{}' })
    git(dir, 'checkout', '-q', '-b', 'work')
    git(dir, 'rm', '-q', '-r', 'tests')
    git(dir, 'commit', '-q', '-m', 'none')
    const found = await findFeatures(dir)
    expect(found.copy).toEqual({ kind: 'branch', dir, ref: 'main' })
    expect(found.files).toEqual([{ path: 'tests/a.feature', text }, { path: 'tests/b.feature', text: F }])
  })

  test('a project with none anywhere is the project folder, with none', async () => {
    expect(await paths(repository({ 'README.md': 'x' }))).toEqual(['project', null, []])
  })
})

describe('what a config names, read as text', () => {
  test.each([
    ['a string', 'playwright.config.ts', "defineBddConfig({ features: 'tests/features/*.feature' })", ['tests/features/*.feature']],
    ['a list, in a folder', 'e2e/playwright.config.ts', "defineBddConfig({ features: ['a/*.feature', \"b\"] })", ['e2e/a/*.feature', 'e2e/b']],
    ['a Playwright config with no Gherkin', 'playwright.config.ts', "export default { features: 'x' }", []],
    ['a variable', 'playwright.config.ts', 'defineBddConfig({ features: places })', []],
    ['a template with a variable in it', 'playwright.config.ts', 'defineBddConfig({ features: `${root}/a` })', []],
    ['a line commented out', 'playwright.config.ts', "defineBddConfig({\n  // features: 'old',\n  features: 'new/**/*.feature',\n})", ['new/**/*.feature']],
    ['a block commented out', 'cucumber.js', "/* paths: ['old'] */\nmodule.exports = { default: { paths: ['new/**/*.feature'] } }", ['new/**/*.feature']],
    ['JSON profiles', 'cucumber.json', '{"default":{"paths":["a"]},"ci":{"paths":["b:12"]}}', ['a', 'b']],
    ['YAML', 'cucumber.yaml', 'default:\n  paths:\n    - "a/*.feature" \n    - b # old\n  format: x\n', ['a/*.feature', 'b']],
    ['YAML on one line', 'cucumber.yml', "default:\n  paths: ['a', b]\n", ['a', 'b']],
    ['package.json', 'package.json', '{"cucumber":{"default":{"paths":["a"]}}}', ['a']],
    ['package.json of anything else', 'package.json', '{"paths":["a"]}', []],
    ['text that is not JSON', 'cucumber.json', '{', []],
  ])('%s', (_, path, text, globs) => expect(configGlobs(path, text)).toEqual(globs))
})

describe('patterns', () => {
  test.each([
    ['features', ['features/a.feature', 'features/x/b.feature']],
    ['./features/', ['features/a.feature', 'features/x/b.feature']],
    ['features/*.feature', ['features/a.feature']],
    ['features/**/*.feature', ['features/a.feature', 'features/x/b.feature']],
    ['**/{a,c}.feature', ['features/a.feature', 'c.feature']],
    ['feature?/a.feature', ['features/a.feature']],
    ['c.feature', ['c.feature']],
    ['.', ['features/a.feature', 'features/x/b.feature', 'c.feature']],
    ['{', []],
  ])('%s', (glob, found) => expect(matching(['features/a.feature', 'features/x/b.feature', 'c.feature'], [glob])).toEqual(found))
})
