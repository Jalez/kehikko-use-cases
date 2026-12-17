import { AstBuilder, GherkinClassicTokenMatcher, Parser } from '@cucumber/gherkin'
import { IdGenerator, type Feature as AstFeature, type Scenario as AstScenario, type Step as AstStep, type Tag } from '@cucumber/messages'

/**
 * The text of one `.feature` file to what the page and the door show. The parser is Cucumber's own, so every
 * keyword, language and corner of the format is read as the project's runner reads it. Pure: text in, data out.
 */

export interface Step {
  /** As the file has it, in the file's language: `Given`, `When`, `*`. */
  keyword: string
  text: string
  docString?: string
  table?: string[][]
}

/** One `Examples:` table of an outline: the first row is its header. */
export interface Examples {
  name: string
  rows: string[][]
}

export interface Scenario {
  name: string
  /** 1-based, in the file. */
  line: number
  /** Where the scenario's line is in the file, in bytes, and what it says: what the canvas is pointed at. */
  from: number
  to: number
  quoted: string
  description: string
  /** Every tag that applies, the Feature's and the Rule's included, as in Gherkin. With their `@`. */
  tags: string[]
  /** The Rule it stands under, when there is one. */
  rule: string | null
  /** The steps of the Rule's own Background. */
  before: Step[]
  steps: Step[]
  examples: Examples[]
}

export interface Feature {
  name: string
  line: number
  description: string
  /** The tags on the Feature itself. */
  tags: string[]
  background: Step[]
  scenarios: Scenario[]
}

/** A file that could not be read as Gherkin: where, and the parser's reason. */
export interface Problem {
  line: number | null
  why: string
}

/** `feature: null` with no problem is a file with nothing in it yet. */
export type Parsed = { ok: true; feature: Feature | null } | { ok: false; problem: Problem }

export function parseFeature(text: string): Parsed {
  try {
    const parser = new Parser(new AstBuilder(IdGenerator.incrementing()), new GherkinClassicTokenMatcher())
    const feature = parser.parse(text).feature
    return { ok: true, feature: feature ? featureOf(feature, lineSpans(text)) : null }
  } catch (error) {
    return { ok: false, problem: problemOf(error) }
  }
}

interface Span {
  from: number
  to: number
  quoted: string
}

/** Each line's bytes, without its indentation and its line ending. */
function lineSpans(text: string): Span[] {
  const spans: Span[] = []
  let at = 0
  for (const line of text.split('\n')) {
    const quoted = line.trim()
    const from = at + Buffer.byteLength(line.slice(0, line.length - line.trimStart().length))
    spans.push({ from, to: from + Buffer.byteLength(quoted), quoted })
    at += Buffer.byteLength(line) + 1
  }
  return spans
}

const names = (tags: readonly Tag[]): string[] => tags.map((tag) => tag.name)

function stepOf(step: AstStep): Step {
  return {
    keyword: step.keyword.trim(),
    text: step.text,
    ...(step.docString ? { docString: step.docString.content } : {}),
    ...(step.dataTable ? { table: step.dataTable.rows.map((row) => row.cells.map((cell) => cell.value)) } : {}),
  }
}

/** A description without the indentation the file gives it. */
const prose = (text: string | undefined): string =>
  (text ?? '').split('\n').map((line) => line.trim()).join('\n').trim()

function scenarioOf(scenario: AstScenario, above: string[], rule: string | null, before: Step[], spans: Span[]): Scenario {
  const line = scenario.location.line
  return {
    name: scenario.name,
    line,
    ...spans[line - 1]!,
    description: prose(scenario.description),
    tags: [...new Set([...above, ...names(scenario.tags)])],
    rule,
    before,
    steps: scenario.steps.map(stepOf),
    examples: scenario.examples.map((one) => ({
      name: one.name,
      rows: [one.tableHeader, ...one.tableBody].flatMap((row) => (row ? [row.cells.map((cell) => cell.value)] : [])),
    })),
  }
}

function featureOf(feature: AstFeature, spans: Span[]): Feature {
  const tags = names(feature.tags)
  const background: Step[] = []
  const scenarios: Scenario[] = []
  for (const child of feature.children) {
    if (child.background) background.push(...child.background.steps.map(stepOf))
    if (child.scenario) scenarios.push(scenarioOf(child.scenario, tags, null, [], spans))
    if (child.rule) {
      const { rule } = child
      const before = rule.children.flatMap((one) => one.background?.steps.map(stepOf) ?? [])
      for (const one of rule.children) {
        if (one.scenario) scenarios.push(scenarioOf(one.scenario, [...tags, ...names(rule.tags)], rule.name, before, spans))
      }
    }
  }
  return { name: feature.name, line: feature.location.line, description: prose(feature.description), tags, background, scenarios }
}

/** The parser throws one error, or one holding several. The first is the one to fix. */
function problemOf(error: unknown): Problem {
  const held = (error as { errors?: unknown[] } | null)?.errors
  const first = (Array.isArray(held) && held.length ? held[0] : error) as { message?: string; location?: { line?: number } } | null
  const message = (typeof first?.message === 'string' ? first.message : String(error)).replace(/^\(\d+:\d+\):\s*/, '')
  return { line: first?.location?.line ?? null, why: plainly(message) }
}

/** The parser lists its own names for what could stand there (`#StepLine`). A person needs the line that does not fit. */
function plainly(message: string): string {
  if (message.startsWith('unexpected end of file')) return 'The file ends before it is finished.'
  const got = /^expected: .*, got '([\s\S]*)'$/.exec(message)?.[1]
  return got === undefined ? message : `“${got}” does not fit here. A step starts with Given, When, Then, And or But.`
}
