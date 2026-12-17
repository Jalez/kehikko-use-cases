import { flatten, nodeOf, rooted, spaceRefSchema, type SpaceNode, type SubtreeNode } from 'kehikot-module-protocol'

import type { Feature, Scenario } from './gherkin.ts'

/**
 * Which spaces a feature's scenarios belong to, from the tags in the file (`@space:<id>`,
 * `@journey:<space>/<step>`) and the folder of a space's default file. Pure, and the same at every depth.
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

export const keyOf = (ids: readonly string[]): string => ids.join('/')

export function link(files: readonly FeatureFile[], tree: readonly SpaceNode[]): Linked {
  const root = rooted(tree)
  const spaces: Record<string, Block[]> = {}
  const unlinked: Block[] = []
  const loose: LooseTag[] = []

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
    const blocks = new Map<string, Block>()
    for (const key of own) blocks.set(key, { path, own: true, scenarios: [] })
    const nowhere: Held[] = []

    feature.scenarios.forEach((scenario: Scenario, index) => {
      const steps = new Map<string, string | null>([...own].map((key) => [key, null]))
      for (const { ids, step } of targets(scenario.tags, scenario.line)) steps.set(keyOf(ids), step ?? steps.get(keyOf(ids)) ?? null)
      if (steps.size === 0) nowhere.push({ index, step: null })
      for (const [key, step] of steps) {
        if (!blocks.has(key)) blocks.set(key, { path, own: false, scenarios: [] })
        blocks.get(key)!.scenarios.push({ index, step })
      }
    })

    for (const [key, block] of blocks) (spaces[key] ??= []).push(block)
    if (nowhere.length || blocks.size === 0) unlinked.push({ path, own: false, scenarios: nowhere })
  }

  for (const list of Object.values(spaces)) list.sort((a, b) => Number(b.own) - Number(a.own) || (a.path < b.path ? -1 : 1))
  return { spaces, unlinked, loose }
}

/** The space a page or an agent asks about, as ids. Anything that is not a path of ids is Root. */
export function idsOf(value: unknown): string[] {
  const parsed = spaceRefSchema.safeParse(typeof value === 'string' ? value.split('/').filter(Boolean) : value)
  return parsed.success ? parsed.data : []
}

/** Whether the tree still has the space. */
export const hasSpace = (tree: readonly SpaceNode[], ids: readonly string[]): boolean => nodeOf(tree, [...ids]) !== null
