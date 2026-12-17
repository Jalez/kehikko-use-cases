import { afterAll, describe, expect, test } from 'bun:test'
import type { SpaceNode } from 'kehikot-module-protocol'

import { readUseCases, type Reading } from '../read.ts'
import { cleanProjects, named, repository, space, tree } from './project.ts'

/** Whole made-up projects, each with a layout of its own, and no tags or settings unless the test says so. */

afterAll(cleanProjects)

const F = (title: string, rest = '  Scenario: One\n    Given x\n') => `Feature: ${title}\n${rest}`
/** Paths only: the title says nothing. */
const plain = (...paths: string[]) => Object.fromEntries(paths.map((path, at) => [path, F(`Subject ${at}`)]))

const read = async (files: Record<string, string>, spaces: SpaceNode[]): Promise<Reading> =>
  (await readUseCases(repository(files), { tree: spaces, worktree: null })).reading

/** Each space's files, by its ids; what is linked to none is under `-`. */
function held(reading: Reading): Record<string, string[]> {
  const entries = Object.entries(reading.spaces).map(([key, blocks]) => [key, blocks.map((one) => one.path)] as const)
  return Object.fromEntries([...entries, ...(reading.unlinked.length ? [['-', reading.unlinked.map((one) => one.path)] as const] : [])])
}
const why = (reading: Reading, path: string) => reading.unlinked.find((one) => one.path === path)?.why

const SPACES = tree({ auth: { login: {}, 'sign-up': {} }, shop: { cart: {}, admin: {} }, search: {} })

describe('flat: every file in one folder, named after its space', () => {
  test('case, dashes, underscores, spaces and a number in front make no difference', async () => {
    const reading = await read(plain('features/Login.feature', 'features/sign_up.feature', 'features/03 - Search.feature', 'features/CART.feature', 'features/notes.feature'), SPACES)
    expect(held(reading)).toEqual({
      'auth/login': ['features/Login.feature'],
      'auth/sign-up': ['features/sign_up.feature'],
      search: ['features/03 - Search.feature'],
      'shop/cart': ['features/CART.feature'],
      '-': ['features/notes.feature'],
    })
    expect(reading.convention).toBe('Files are linked to spaces by their file name: 4 of the 4 linked files follow this.')
    expect(why(reading, 'features/notes.feature')).toBeUndefined()
  })

  test('the path of the space in the name, with dots, dashes or capitals', async () => {
    const reading = await read(plain('auth.login.feature', 'auth-sign-up.feature', 'shopCart.feature', 'search.fi.feature'), SPACES)
    expect(held(reading)).toEqual({ 'auth/login': ['auth.login.feature'], 'auth/sign-up': ['auth-sign-up.feature'], 'shop/cart': ['shopCart.feature'], search: ['search.fi.feature'] })
  })

  test('words every name has beside the space are learned from the files', async () => {
    const reading = await read(plain('uc-login.feature', 'uc-cart.feature', 'uc-search.feature', 'uc-other.feature', 'old-admin.feature'), SPACES)
    expect(held(reading)).toEqual({ 'auth/login': ['uc-login.feature'], 'shop/cart': ['uc-cart.feature'], search: ['uc-search.feature'], '-': ['old-admin.feature', 'uc-other.feature'] })
    expect(reading.convention).toBe('Files are linked to spaces by their file name, with “uc” before it: 3 of the 3 linked files follow this.')
  })
})

describe('nested: folders follow the tree of spaces', () => {
  const spaces = tree({ auth: { login: {}, admin: {} }, shop: { admin: {}, cart: {} } })
  const files = plain(
    'features/auth/login.feature', 'features/auth/admin.feature', 'features/shop/admin.feature', 'features/shop/cart/pay/card.feature', 'features/auth/other.feature',
  )

  test('the folders say which of two spaces with one name it is; a file between is its folder\'s', async () => {
    const reading = await read(files, spaces)
    expect(held(reading)).toEqual({
      'auth/admin': ['features/auth/admin.feature'],
      'auth/login': ['features/auth/login.feature'],
      auth: ['features/auth/other.feature'],
      'shop/admin': ['features/shop/admin.feature'],
      'shop/cart': ['features/shop/cart/pay/card.feature'],
    })
    expect(reading.spaces['shop/admin']![0]!.own).toBe(true)
    expect(reading.convention).toBe('Files are linked to spaces by their path, which follows the tree of spaces: 5 of the 5 linked files follow this.')
  })

  test('a file outside the pattern is not linked by half of it', async () => {
    const reading = await read({ ...files, ...plain('features/partners/login.feature', 'features/admin.feature', 'features/auth/cart.feature') }, spaces)
    expect(held(reading)['-']).toEqual(['features/admin.feature', 'features/auth/cart.feature', 'features/partners/login.feature'])
    expect(why(reading, 'features/admin.feature')).toBe('It fits more than one space: Auth › Admin by its file name, Shop › Admin by its file name.')
    expect(why(reading, 'features/auth/cart.feature')).toBe('It fits more than one space: Auth by its folder, Shop › Cart by its file name.')
    expect(why(reading, 'features/partners/login.feature')).toBe('It is named after Auth › Login, but it is not in that space’s folder, as the other files are.')
  })

  test('a folder that holds every file, or is only for tests, is not a space', async () => {
    const odd = tree({ docs: {}, features: {}, auth: {} })
    const reading = await read(plain('docs/features/auth/a.feature', 'docs/features/b.feature'), odd)
    expect(held(reading)).toEqual({ auth: ['docs/features/auth/a.feature'], '-': ['docs/features/b.feature'] })
  })
})

describe('a monorepo: packages/*/features', () => {
  const spaces = tree({ accounts: {}, billing: { invoices: {} }, search: {} })
  test('the package is the space, whatever its files are called', async () => {
    const reading = await read(plain(
      'packages/accounts/features/a.feature', 'packages/accounts/features/b.feature', 'packages/billing/features/c.feature',
      'packages/billing/features/invoices.feature', 'packages/accounts/features/search.feature', 'packages/tools/features/d.feature',
    ), spaces)
    expect(held(reading)).toEqual({
      accounts: ['packages/accounts/features/a.feature', 'packages/accounts/features/b.feature'],
      billing: ['packages/billing/features/c.feature'],
      'billing/invoices': ['packages/billing/features/invoices.feature'],
      '-': ['packages/accounts/features/search.feature', 'packages/tools/features/d.feature'],
    })
  })

  test('where folders alone say the space, a file name that is also a space is settled by the folder', async () => {
    const reading = await read(plain(
      'packages/accounts/features/a.feature', 'packages/accounts/features/b.feature', 'packages/billing/features/c.feature',
      'packages/billing/features/d.feature', 'packages/accounts/features/search.feature',
    ), tree({ accounts: {}, billing: {}, search: {} }))
    expect(held(reading).accounts).toContain('packages/accounts/features/search.feature')
    expect(reading.unlinked).toEqual([])
    expect(reading.convention).toBe('Files are linked to spaces by the folder they are in: 5 of the 5 linked files follow this.')
  })
})

describe('mixed languages', () => {
  const spaces = named(space('login', 'Kirjautuminen'), space('orders', 'Tilausten ka\u0308sittely'), space('search', '検索'), space('export', 'Экспорт'))
  test('names and titles in any language and script, in files in any language', async () => {
    const reading = await read({
      'features/fi/kirjautuminen.feature': '# language: fi\nOminaisuus: Sisään\n  Tapaus: Yksi\n    Oletetaan x\n',
      'features/en/login.feature': F('Getting in'),
      'features/fi/tilausten-käsittely.feature': '# language: fi\nOminaisuus: Muu\n',
      'features/ja/001.feature': '# language: ja\n機能: 検索\n  シナリオ: 一\n    前提x\n',
      'features/ru/экспорт.feature': '# language: ru\nФункция: Всё\n',
    }, spaces)
    expect(held(reading)).toEqual({
      login: ['features/en/login.feature', 'features/fi/kirjautuminen.feature'],
      orders: ['features/fi/tilausten-käsittely.feature'],
      search: ['features/ja/001.feature'],
      export: ['features/ru/экспорт.feature'],
    })
    expect(reading.problems).toEqual([])
  })
})

describe('no logic at all', () => {
  test('nothing is linked by a word that only happens to be there', async () => {
    const reading = await read({
      'stuff/a1.feature': F('Things that work'),
      'stuff/login-and-cart.feature': F('Login and cart'),
      'old/new login.feature': F('The login page, again'),
      'old/searching.feature': F('Research'),
      'misc/admin2.feature': F('Admin of everything'),
      'misc/cart stuff.feature': F('Various'),
    }, SPACES)
    expect(reading.spaces).toEqual({})
    expect(reading.unlinked.length).toBe(6)
    expect(reading.convention).toBeNull()
  })

  test('names that fit two spaces are left, with why', async () => {
    const reading = await read({ 'cart/login.feature': F('x'), 'z/q.feature': F('y') }, SPACES)
    expect(reading.spaces).toEqual({})
    expect(why(reading, 'cart/login.feature')).toBe('It fits more than one space: Auth › Login by its file name, Shop › Cart by its folder.')
  })
})

describe('titles', () => {
  test('a Feature\'s title, and a more exact one than the folder', async () => {
    const reading = await read({ 'a/1.feature': F('Sign up'), 'a/2.feature': F('Search'), 'a/3.feature': F('Cart'), 'auth/4.feature': F('Login'), 'b/5.feature': F('Cart and search') }, SPACES)
    expect(held(reading)).toEqual({ 'auth/sign-up': ['a/1.feature'], search: ['a/2.feature'], 'shop/cart': ['a/3.feature'], 'auth/login': ['auth/4.feature'], '-': ['b/5.feature'] })
    expect(reading.convention).toBe('Files are linked to spaces by the title of the Feature: 4 of the 4 linked files follow this.')
  })

  test('a Rule\'s title links its scenarios: in a file of no space, or to a space under the file\'s own', async () => {
    const rules = '  Rule: Login\n    Scenario: In\n      Given x\n  Rule: Search\n    Scenario: Find\n      Given x\n  Rule: Other\n    Scenario: Rest\n      Given x\n'
    const reading = await read({ 'a/everything.feature': F('Everything', rules), 'a/auth.feature': F('All of it', rules) }, SPACES)
    const at = (key: string) => reading.spaces[key]!.map((one) => [one.path, one.own, one.scenarios.map((held) => held.index)])
    expect(at('auth')).toEqual([['a/auth.feature', true, [0, 1, 2]]])
    expect(at('auth/login')).toEqual([['a/auth.feature', false, [0]], ['a/everything.feature', false, [0]]])
    expect(at('search')).toEqual([['a/everything.feature', false, [1]]])
    expect(reading.unlinked.map((one) => [one.path, one.scenarios.map((held) => held.index)])).toEqual([['a/everything.feature', [2]]])
  })

  test('a Rule\'s title that fits two spaces is left, with why', async () => {
    const spaces = tree({ auth: { admin: {} }, shop: { admin: {} } })
    const reading = await read({ 'a/x.feature': F('X', '  Rule: Admin\n    Scenario: One\n      Given x\n') }, spaces)
    expect(reading.spaces).toEqual({})
    expect(why(reading, 'a/x.feature')).toBe('The rule “Admin” fits more than one space: Auth › Admin, Shop › Admin.')
  })
})

describe('a tag wins', () => {
  test('over the folder, the name and the title, on a Feature and on a scenario', async () => {
    const reading = await read({
      'auth/login.feature': `@space:shop\n${F('Login')}`,
      'auth/sign-up.feature': F('Sign up', '  @space:search\n  Scenario: Elsewhere\n    Given x\n  Scenario: Here\n    Given x\n'),
    }, SPACES)
    expect(held(reading)).toEqual({ shop: ['auth/login.feature'], search: ['auth/sign-up.feature'], 'auth/sign-up': ['auth/sign-up.feature'] })
    expect(reading.spaces['auth/sign-up']![0]).toMatchObject({ own: false, scenarios: [{ index: 1 }] })
  })

  test('a tag that names no space is not replaced by a guess', async () => {
    const reading = await read({ 'auth/login.feature': `@space:gone\n${F('Login')}` }, SPACES)
    expect(reading.spaces).toEqual({})
    expect(reading.loose.length).toBe(1)
  })

  test('a project that tags everything has no pattern to say', async () => {
    const reading = await read({ 'auth/login.feature': `@space:shop\n${F('Login')}`, 'b.feature': F('Search', '  @journey:shop/pay\n  Scenario: One\n    Given x\n') }, SPACES)
    expect(Object.keys(reading.spaces)).toEqual(['shop'])
    expect(reading.convention).toBeNull()
  })

  test('tagged files that do not follow the names keep a pattern from being learned', async () => {
    const tagged = Object.fromEntries(['a', 'b', 'c', 'd'].map((one) => [`x/${one}.feature`, `@space:shop\n${F(one)}`]))
    const reading = await read({ ...tagged, ...plain('y/login.feature', 'y/search.feature', 'y/cart.feature') }, SPACES)
    expect(reading.convention).toBe('Files are linked to spaces where a folder, a file name or a title is the space’s name. They follow no one pattern.')
  })
})
