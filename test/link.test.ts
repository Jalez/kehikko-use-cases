import { describe, expect, test } from 'bun:test'
import { rooted } from 'kehikot-module-protocol'

import { parseFeature } from '../gherkin.ts'
import { link, targetOf, type FeatureFile } from '../link.ts'
import { tree } from './project.ts'

const spaces = tree({ auth: { login: { passkeys: {} }, admin: {} }, shop: { admin: {} } })
const root = rooted(spaces)
const file = (path: string, text: string, home: string[] | null = null): FeatureFile => {
  const parsed = parseFeature(text)
  if (!parsed.ok || !parsed.feature) throw new Error('not a feature')
  return { path, feature: parsed.feature, home }
}

describe('the space a tag names', () => {
  const at = (tag: string) => {
    const read = targetOf(tag, root)
    return read?.ok ? [read.target.ids.join('/'), read.target.step] : read?.why ?? null
  }

  test('a path, or one id when only one space has it, at any depth', () => {
    expect(at('@space:auth')).toEqual(['auth', null])
    expect(at('@space:auth/login/passkeys')).toEqual(['auth/login/passkeys', null])
    expect(at('@space:passkeys')).toEqual(['auth/login/passkeys', null])
    expect(at('@space:login/passkeys')).toEqual(['auth/login/passkeys', null])
    expect(at('@space:/')).toEqual(['', null])
  })

  test('an id of two spaces, of none, or with nothing after it, says so', () => {
    expect(at('@space:admin')).toBe('Several spaces are called admin. Write the whole path.')
    expect(at('@space:gone')).toBe('There is no space gone.')
    expect(at('@space:auth/gone')).toBe('The space auth has no space gone under it.')
    expect(at('@space:')).toBe('It names no space.')
  })

  test('a journey is the longest start of the path that is a space; the rest is the step', () => {
    expect(at('@journey:auth/reset')).toEqual(['auth', 'reset'])
    expect(at('@journey:auth/login')).toEqual(['auth/login', null])
    expect(at('@journey:auth/login/first-time')).toEqual(['auth/login', 'first-time'])
  })

  test('any other tag names none', () => expect(at('@slow')).toBeNull())
})

describe('what each space holds', () => {
  test('a feature tagged with the space is its own file, first; scenarios in other files follow', () => {
    const linked = link([
      file('a.feature', 'Feature: A\n  @journey:auth/reset\n  Scenario: One\n    Given x\n  Scenario: Two\n    Given x\n'),
      file('z.feature', '@space:auth\nFeature: Z\n  Scenario: Three\n    Given x\n  @journey:auth/reset\n  Scenario: Four\n    Given x\n'),
    ], spaces)
    expect(linked.spaces).toEqual({
      auth: [
        { path: 'z.feature', own: true, scenarios: [{ index: 0, step: null }, { index: 1, step: 'reset' }] },
        { path: 'a.feature', own: false, scenarios: [{ index: 0, step: 'reset' }] },
      ],
    })
    expect(linked.unlinked).toEqual([{ path: 'a.feature', own: false, scenarios: [{ index: 1, step: null }] }])
  })

  test('one file can hold scenarios of several spaces, and a default file needs no tag', () => {
    const linked = link([
      file('mixed.feature', 'Feature: M\n  @space:auth @space:shop\n  Scenario: Both\n    Given x\n'),
      file('.kehikot/x.feature', 'Feature: D\n  Scenario: Home\n    Given x\n', ['shop', 'admin']),
    ], spaces)
    expect(Object.keys(linked.spaces).sort()).toEqual(['auth', 'shop', 'shop/admin'])
    expect(linked.spaces['shop/admin']![0]!.own).toBe(true)
    expect(linked.unlinked).toEqual([])
  })

  test('a feature with no scenarios yet is still shown: in its space, or with those linked to none', () => {
    const linked = link([file('a.feature', '@space:auth\nFeature: A\n'), file('b.feature', 'Feature: B\n')], spaces)
    expect(linked.spaces.auth).toEqual([{ path: 'a.feature', own: true, scenarios: [] }])
    expect(linked.unlinked).toEqual([{ path: 'b.feature', own: false, scenarios: [] }])
  })

  test('a tag that names no space is said once, and its scenarios are still shown', () => {
    const linked = link([file('a.feature', '@space:gone\nFeature: A\n  Scenario: One\n    Given x\n  Scenario: Two\n    Given x\n')], spaces)
    expect(linked.loose).toEqual([{ path: 'a.feature', line: 2, tag: '@space:gone', why: 'There is no space gone.' }])
    expect(linked.unlinked[0]!.scenarios.length).toBe(2)
  })
})
