import { ROOT_SPACE_NAME, flatten, nodeOf, rooted, spaceSaid, type SubtreeNode } from 'kehikot-module-protocol'

import type { Scenario, Step } from './gherkin.ts'
import { keyOf, type Block } from './link.ts'
import type { Reading } from './read.ts'
import { copySaid } from './src/copy-said.ts'

/** What the door answers: one space's use cases as lines. Pure. */

/** Past this an answer gives the names only, and `scenario` gives one in full. */
export const ANSWER_MAX = 16_000

const nameOf = (node: SubtreeNode): string => (node.ids.length ? `${spaceSaid(node.path)} (${node.ids.join('/')})` : ROOT_SPACE_NAME)

const stepLines = (steps: readonly Step[], indent: string): string[] =>
  steps.flatMap((step) => [
    `${indent}${step.keyword} ${step.text}`,
    ...(step.docString !== undefined ? ['"""', ...step.docString.split('\n'), '"""'].map((line) => `${indent}  ${line}`) : []),
    ...(step.table ?? []).map((row) => `${indent}  | ${row.join(' | ')} |`),
  ])

function full(scenario: Scenario): string[] {
  return [
    ...(scenario.description ? scenario.description.split('\n').map((line) => `    ${line}`) : []),
    ...(scenario.before.length ? ['    Background of the rule:', ...stepLines(scenario.before, '      ')] : []),
    ...stepLines(scenario.steps, '    '),
    ...scenario.examples.flatMap((one) => [`    Examples:${one.name ? ` ${one.name}` : ''}`, ...one.rows.map((row) => `      | ${row.join(' | ')} |`)]),
  ]
}

function blockLines(reading: Reading, block: Block, whole: boolean, only: string | null): string[] {
  const feature = reading.features[block.path]!
  const held = block.scenarios.filter((one) => only === null || feature.scenarios[one.index]!.name === only)
  if (only !== null && held.length === 0) return []
  return [
    ...(block.why ? [block.why] : []),
    `Feature: ${feature.name} — ${block.path}:${feature.line}${block.own ? '' : ' (the file also has scenarios of other spaces, or of none)'}`,
    ...(whole && feature.description ? feature.description.split('\n').map((line) => `  ${line}`) : []),
    ...(whole && feature.background.length ? ['  Background:', ...stepLines(feature.background, '    ')] : []),
    ...held.flatMap(({ index, step }) => {
      const scenario = feature.scenarios[index]!
      const about = [scenario.rule ? `rule: ${scenario.rule}` : '', step ? `step: ${step}` : '', scenario.tags.join(' ')].filter(Boolean).join('; ')
      return [`  Scenario: ${scenario.name} — line ${scenario.line}${about ? ` [${about}]` : ''}`, ...(whole ? full(scenario) : [])]
    }),
  ]
}

export function saidFeatures(reading: Reading, ids: readonly string[], scenario: string | null = null): string {
  const view = nodeOf(rooted(reading.tree), [...ids])
  if (!view) return 'That space is not in the project any more.'
  const lines = (whole: boolean): string[] => {
    const spaces = flatten(view).flatMap(({ node }) => {
      const blocks = (reading.spaces[keyOf(node.ids)] ?? []).flatMap((block) => blockLines(reading, block, whole, scenario))
      return blocks.length ? [`## ${nameOf(node)}`, ...blocks] : []
    })
    const loose = ids.length ? [] : reading.unlinked.flatMap((block) => blockLines(reading, block, whole, scenario))
    return [...spaces, ...(loose.length ? ['## Not linked to a space', ...loose] : [])]
  }
  let body = lines(true)
  let shortened = false
  if (scenario === null && body.join('\n').length > ANSWER_MAX) {
    body = lines(false)
    shortened = true
  }
  if (!body.length) body = [scenario === null ? `${nameOf(view)} has no use cases.` : `${nameOf(view)} has no scenario called "${scenario}".`]
  let text = body.join('\n')
  if (text.length > ANSWER_MAX) text = `${text.slice(0, text.lastIndexOf('\n', ANSWER_MAX))}\nMore is not shown. Ask about one sub-space with \`space\`.`
  return [
    `Files are read from ${copySaid(reading.copy)}. This does not say which scenarios a test covers.`,
    ...(reading.convention ? [reading.convention] : []),
    ...(shortened ? ['Too long to give in full, so these are the names. Give `scenario` (its exact name) for one in full.'] : []),
    text,
    ...(reading.settingsProblem ? [reading.settingsProblem] : []),
    ...(reading.problems.length ? ['## Files not shown', ...reading.problems.map((one) => `- ${one.path}${one.line ? `:${one.line}` : ''}: ${one.why}`)] : []),
    ...(ids.length === 0 && reading.loose.length ? ['## Tags that name no space', ...reading.loose.map((one) => `- ${one.tag} (${one.path}:${one.line}): ${one.why}`)] : []),
  ].join('\n')
}
