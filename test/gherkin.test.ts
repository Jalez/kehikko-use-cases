import { describe, expect, test } from 'bun:test'

import { parseFeature, type Feature } from '../gherkin.ts'

const read = (text: string): Feature => {
  const parsed = parseFeature(text)
  if (!parsed.ok || !parsed.feature) throw new Error(JSON.stringify(parsed))
  return parsed.feature
}

describe('reading one feature file', () => {
  test('a feature with a background, a rule, an outline, a table and a doc string', () => {
    const feature = read(`@space:auth
Feature: Signing in
  A member signs in.

  Background:
    Given Sam has an account

  @smoke
  Scenario: With a password
    When Sam signs in with
      | name | Sam |
    Then Sam is told
      """
      Hello
      """

  @slow
  Rule: Lockout
    Background:
      Given the limit is 3

    Scenario Outline: After <n> tries
      When Sam fails <n> times
      Then Sam is <state>

      Examples: Around the limit
        | n | state  |
        | 2 | in     |
        | 3 | locked |
`)
    expect([feature.name, feature.description, feature.tags]).toEqual(['Signing in', 'A member signs in.', ['@space:auth']])
    expect(feature.background).toEqual([{ keyword: 'Given', text: 'Sam has an account' }])
    const [password, lockout] = feature.scenarios
    expect(password!.tags).toEqual(['@space:auth', '@smoke'])
    expect(password!.steps).toEqual([
      { keyword: 'When', text: 'Sam signs in with', table: [['name', 'Sam']] },
      { keyword: 'Then', text: 'Sam is told', docString: 'Hello' },
    ])
    expect([lockout!.rule, lockout!.tags, lockout!.before[0]!.text]).toEqual(['Lockout', ['@space:auth', '@slow'], 'the limit is 3'])
    expect(lockout!.examples).toEqual([{ name: 'Around the limit', rows: [['n', 'state'], ['2', 'in'], ['3', 'locked']] }])
  })

  test('another language keeps its own keywords', () => {
    const feature = read('# language: fi\nOminaisuus: Kirjautuminen\n  Tapaus: Salasanalla\n    Oletetaan että tili on\n    Kun kirjaudun\n')
    expect(feature.scenarios[0]!.steps.map((one) => one.keyword)).toEqual(['Oletetaan', 'Kun'])
  })

  test('a scenario says where its line is in bytes, past letters of more than one byte and Windows line endings', () => {
    const text = 'Feature: Käyttö\r\n\r\n  Scenario: Ääni\r\n    Given a\r\n'
    const { from, to, quoted } = read(text).scenarios[0]!
    expect(quoted).toBe('Scenario: Ääni')
    expect(Buffer.from(text).subarray(from, to).toString()).toBe(quoted)
  })

  test('a file that does not parse says its line and what does not fit, in plain words', () => {
    const parsed = parseFeature('Feature: A\n  Scenario: B\n    Given x\n    nonsense\n')
    expect(parsed.ok).toBe(false)
    if (parsed.ok) return
    expect(parsed.problem.line).toBe(4)
    expect(parsed.problem.why).toBe('“nonsense” does not fit here. A step starts with Given, When, Then, And or But.')
  })

  test('an unfinished file, and a reason the parser words itself', () => {
    const why = (text: string) => { const parsed = parseFeature(text); return parsed.ok ? null : parsed.problem.why }
    expect(why('@space:auth\n')).toBe('The file ends before it is finished.')
    expect(why('# language: xx\nFeature: A\n')).toContain('Language not supported')
  })

  test('an empty file is a file with nothing in it, not a problem', () => {
    expect(parseFeature('')).toEqual({ ok: true, feature: null })
    expect(parseFeature('# later\n')).toEqual({ ok: true, feature: null })
  })
})
