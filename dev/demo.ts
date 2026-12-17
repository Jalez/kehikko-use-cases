import { mkdirSync, mkdtempSync, realpathSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'

/** A small project to look at the page with (`bun run stub`): one of each thing it shows. */
const FILES: Record<string, string> = {
  '.kehikot/modules/host/space.json': '{}',
  'features/signing-in.feature': `@space:account
Feature: Signing in
  A member signs in with a password or a passkey.

  Background:
    Given Sam has an account

  Scenario: A member signs in with a passkey
    Given Sam has added a passkey
    When Sam signs in with it
    Then Sam sees the start page

  @journey:account/recover
  Scenario: A forgotten password is reset
    When Sam asks for a new password
    Then Sam gets this message:
      """
      Choose a new password within an hour.
      """

  Rule: Too many tries lock the account
    Scenario Outline: After <tries> wrong passwords
      When Sam gives a wrong password <tries> times
      Then the account is <state>

      Examples:
        | tries | state  |
        | 2     | open   |
        | 3     | locked |
`,
  'features/export.feature': `Feature: What an export contains
  @space:account
  Scenario: An export holds the member's own details
    When Sam exports the account
    Then the file holds
      | part    | rows |
      | profile | 1    |
      | orders  | 12   |

  Scenario: An export is deleted after a week
    Given an export from last week
    Then it is gone
`,
  'features/passkeys.feature': `@space:account/passkeys
Feature: Passkeys
  Scenario: A member removes a passkey
    Given Sam has two passkeys
    When Sam removes one
    Then one is left
`,
  'features/account/profile.feature': 'Feature: My details\n  Scenario: A member changes their name\n    When Sam saves a new name\n    Then the start page greets Sam by it\n',
  'features/search.feature': 'Feature: Finding things\n  Scenario: A word finds a product\n    When Sam looks for a lamp\n    Then Sam sees lamps\n',
  'features/search/checkout.feature': 'Feature: Buying from the results\n  Scenario: One press buys\n    When Sam presses Buy beside a lamp\n    Then the lamp is in the basket\n',
  'features/unfinished.feature': 'Feature: Unfinished\n  Scenario: One\n    Given a step\n    and a line that is not one\n',
  '.kehikot/spaces/checkout/modules/use-cases/use-cases.feature': 'Feature: Paying\n  Scenario: A member pays by card\n    Given a full basket\n    When Sam pays\n    Then Sam gets a receipt\n',
}

export function demoProject(): string {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), 'kehikot-stub-project-')))
  for (const [path, text] of Object.entries(FILES)) {
    mkdirSync(dirname(join(dir, path)), { recursive: true })
    writeFileSync(join(dir, path), text)
  }
  return dir
}

const space = (id: string, name: string, children: unknown[] = []) => ({ id, name, children })
export const DEMO_TREE = [space('account', 'Account', [space('passkeys', 'Passkeys'), space('profile', 'Profile')]), space('checkout', 'Checkout'), space('search', 'Search')]
