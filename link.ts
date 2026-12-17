import { flatten, nodeOf, rooted, spaceRefSchema, type SpaceNode, type SubtreeNode } from 'kehikot-module-protocol'

import type { Feature, Scenario } from './gherkin.ts'
import { isUnder, place, severalSaid, type Candidate } from './place.ts'

/**
 * Which spaces a feature's scenarios belong to: from the tags in the file (`@space:<id>`,
 * `@journey:<space>/<step>`), the folder of a space's default file, and, for what has no tag, the project's own
 * names (`place.ts`). Pure, and the same at every depth.
 */

/** One `.feature` file that parsed: where it is, and what it says. */
export interface FeatureFile {
  /** Relative to the checkout. */
  path: string
  feature: Feature
  /** The space whose folder keeps it, for a space's default file; null for one of the project's own. */
  home: string[] | null
}

/** A scenario as one space shows it: its place in `feature.scenarios`, and the step of the space's journey it names. */
export interface Held {
  index: number
  step: string | null
}

/** What one space holds of one file. */
export interface Block {
  path: string
  /** The whole Feature is this space's: its own file. False: the file has scenarios that name this space. */
  own: boolean
  scenarios: Held[]
  /** Not linked to a space: why, when its names do say something. */
  why?: string
}

/** A tag that names no space, or more than one. */
export interface LooseTag {
  path: string
  line: number
  tag: string
  why: string
}

export interface Linked {
  /** What each space holds itself, by its ids joined with `/` (`''` is Root). Its own file first, then by path. */
  spaces: Record<string, Block[]>
  /** What no space holds: shown at Root, at the end. */
  unlinked: Block[]
  loose: LooseTag[]
  /** How files without a tag were linked, in one sentence. Null when none were. */
  convention: string | null
}

type Target = { ids: string[]; step: string | null }
type Read = { ok: true; target: Target } | { ok: false; why: string }

const SPACE = '@space:'
const JOURNEY = '@journey:'

/** The space a tag names, `null` for a tag that names none by design (`@slow`). */
export function targetOf(tag: string, root: SubtreeNode): Read | null {
  const prefix = [SPACE, JOURNEY].find((one) => tag.startsWith(one))
  if (!prefix) return null
  const path = tag.slice(prefix.length).split('/').filter(Boolean)
  if (prefix === SPACE && path.length === 0 && tag === `${SPACE}/`) return { ok: true, target: { ids: [], step: null } }
  const [first, ...rest] = path
  if (first === undefined) return { ok: false, why: 'It names no space.' }
  /* A path starts at the top of the tree; a space that moved deeper is still found by its id, when only one has it. */
  const named = flatten(root).map((one) => one.node).filter((node) => node.id === first)
  const start = root.children.find((node) => node.id === first) ?? (named.length === 1 ? named[0]! : null)
  if (!start) return { ok: false, why: named.length ? `Several spaces are called ${first}. Write the whole path.` : `There is no space ${first}.` }
  let at = start
  while (rest.length) {
    const next = at.children.find((node) => node.id === rest[0])
    if (!next) break
    at = next
    rest.shift()
  }
  if (prefix === SPACE && rest.length) return { ok: false, why: `The space ${at.ids.join('/')} has no space ${rest[0]} under it.` }
  return { ok: true, target: { ids: at.ids, step: rest.length ? rest.join('/') : null } }
}

/** Whether a tag is meant to name a space, also when it names none that is there: a name never stands in for it. */
const isLink = (tag: string): boolean => tag.startsWith(SPACE) || tag.startsWith(JOURNEY)

export const keyOf = (ids: readonly string[]): string => ids.join('/')

export function link(files: readonly FeatureFile[], tree: readonly SpaceNode[]): Linked {
  const root = rooted(tree)
  const spaces: Record<string, Block[]> = {}
  const unlinked: Block[] = []
  const loose: LooseTag[] = []
  const places = place(files.flatMap((file) => candidateOf(file, root)), root)

  for (const file of files) {
    const { feature, path } = file
    const said = new Set<string>()
    const targets = (tags: readonly string[], line: number): Target[] =>
      tags.flatMap((tag) => {
        const read = targetOf(tag, root)
        if (!read) return []
        if (read.ok) return [read.target]
        /* A Feature's tag is on every scenario too: said once. */
        if (!said.has(tag)) loose.push({ path, line, tag, why: read.why })
        said.add(tag)
        return []
      })

    const own = new Set(targets(feature.tags, feature.line).map((one) => keyOf(one.ids)))
    if (file.home) own.add(keyOf(file.home))
    const placed = places.files.get(path)
    const home = placed?.space ?? null
    const whys = new Set(placed?.why ? [placed.why] : [])
    const blocks = new Map<string, Block>()
    for (const key of own) blocks.set(key, { path, own: true, scenarios: [] })
    /* By its names, the whole Feature is the space's unless a scenario's own tag takes it elsewhere. */
    if (home) blocks.set(keyOf(home.ids), { path, own: !feature.scenarios.some((one) => one.tags.some(isLink)), scenarios: [] })
    const nowhere: Held[] = []

    feature.scenarios.forEach((scenario: Scenario, index) => {
      const steps = new Map<string, string | null>([...own].map((key) => [key, null]))
      for (const { ids, step } of targets(scenario.tags, scenario.line)) steps.set(keyOf(ids), step ?? steps.get(keyOf(ids)) ?? null)
      if (placed && !scenario.tags.some(isLink)) {
        if (home) steps.set(keyOf(home.ids), null)
        /* In a file that has a space, a Rule can only be more exact: its title says nothing of other spaces. */
        const titled = scenario.rule === null ? [] : places.titled(scenario.rule).filter((node) => !home || isUnder(node, home))
        if (titled.length === 1) steps.set(keyOf(titled[0]!.ids), null)
        else if (titled.length && !home) whys.add(`The rule “${scenario.rule}” fits more than one space: ${severalSaid(titled)}.`)
      }
      if (steps.size === 0) nowhere.push({ index, step: null })
      for (const [key, step] of steps) {
        if (!blocks.has(key)) blocks.set(key, { path, own: false, scenarios: [] })
        blocks.get(key)!.scenarios.push({ index, step })
      }
    })

    for (const [key, block] of blocks) (spaces[key] ??= []).push(block)
    if (nowhere.length || blocks.size === 0) unlinked.push({ path, own: false, scenarios: nowhere, ...(whys.size ? { why: [...whys].join(' ') } : {}) })
  }

  for (const list of Object.values(spaces)) list.sort((a, b) => Number(b.own) - Number(a.own) || (a.path < b.path ? -1 : 1))
  return { spaces, unlinked, loose, convention: places.convention }
}

/** What the project's names are asked about: files with something no tag links, and, to learn from, those a tag does. */
function candidateOf({ path, feature, home }: FeatureFile, root: SubtreeNode): Candidate[] {
  if (home) return []
  const links = feature.tags.filter(isLink)
  if (links.length) {
    const tagged = links.flatMap((tag) => {
      const read = targetOf(tag, root)
      return read?.ok ? [keyOf(read.target.ids)] : []
    })
    return [{ path, feature, tagged }]
  }
  const all = feature.scenarios.length > 0 && feature.scenarios.every((one) => one.tags.some(isLink))
  return all ? [] : [{ path, feature, tagged: null }]
}

/** The space a page or an agent asks about, as ids. Anything that is not a path of ids is Root. */
export function idsOf(value: unknown): string[] {
  const parsed = spaceRefSchema.safeParse(typeof value === 'string' ? value.split('/').filter(Boolean) : value)
  return parsed.success ? parsed.data : []
}

/** Whether the tree still has the space. */
export const hasSpace = (tree: readonly SpaceNode[], ids: readonly string[]): boolean => nodeOf(tree, [...ids]) !== null
