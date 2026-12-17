import { existsSync, readFileSync, realpathSync, renameSync, statSync, writeFileSync } from 'node:fs'
import { isAbsolute, join } from 'node:path'

import { flatten, moduleDir, moduleFile, rooted, within, type SpaceNode } from 'kehikot-module-protocol'
import { ensureModuleDir, projectOnTree } from 'kehikot-module-protocol/serve'

import { readInside } from './find.ts'
import { ID } from './manifest.ts'

/**
 * What this module keeps in a project, all of it under `.kehikot/` in this module's own folder of a space
 * (`moduleDir`, `moduleFile`): the settings in Root's, and a space's default `.feature` file in that space's.
 * The feature files a project has are the project's; `find.ts` reads them and nothing here writes them.
 */

export type Result<T> = { ok: true; value: T } | { ok: false; error: string }

/** A space's default file, for a space with no file in the project. Written by a person or an agent by hand. */
export const DEFAULT_FILE = 'use-cases.feature'
const SETTINGS = 'settings'

export interface Settings {
  /** Globs of the project's feature files, relative to the project. Empty: the other rules apply. */
  featureFiles: string[]
}

const NOT_ON_TREE = 'This project does not keep its data in its tree of spaces yet. Open it in Kehikot once, then try again.'

/** The project's real folder, or a sentence. */
export function projectRoot(project: string | null | undefined): Result<string> {
  const raw = project?.trim() ?? ''
  if (!raw) return { ok: false, error: 'No project is open. Open one in Kehikot.' }
  if (!isAbsolute(raw)) return { ok: false, error: `"${raw}" is not an absolute path.` }
  try {
    const real = realpathSync(raw)
    return statSync(real).isDirectory() ? { ok: true, value: real } : { ok: false, error: `"${raw}" is not a folder.` }
  } catch {
    return { ok: false, error: `There is no folder at "${raw}" on this computer.` }
  }
}

/** The settings as kept. `problem` when the file is there and cannot be read: the defaults then apply. */
export function readSettings(root: string): { values: Settings; raw: Record<string, unknown>; problem?: string } {
  const file = projectOnTree(root) ? moduleFile(root, ID, SETTINGS, [])! : null
  if (!file || !existsSync(file)) return { values: { featureFiles: [] }, raw: {} }
  try {
    if (!within(root, realpathSync(file))) throw new Error('outside')
    const raw = JSON.parse(readFileSync(file, 'utf8')) as Record<string, unknown>
    const globs = raw.featureFiles
    return { values: { featureFiles: Array.isArray(globs) ? globs.filter((one): one is string => typeof one === 'string' && one.trim() !== '') : [] }, raw }
  } catch {
    return { values: { featureFiles: [] }, raw: {}, problem: 'The settings of Use Cases could not be read, so the usual places are searched. Fix or remove the file.' }
  }
}

/** Keep one setting. A sentence when it was not kept, null when it was. */
export function writeSetting(project: string, key: string, value: unknown): string | null {
  const root = projectRoot(project)
  if (!root.ok) return root.error
  if (!projectOnTree(root.value)) return NOT_ON_TREE
  const held = readSettings(root.value)
  if (held.problem) return held.problem
  if (key === 'featureFiles' && Array.isArray(value)) {
    const out = value.find((one) => typeof one === 'string' && (isAbsolute(one) || one.split('/').includes('..')))
    if (out !== undefined) return `"${String(out)}" is outside the project. Write the path from the project's folder, such as features/**/*.feature.`
  }
  try {
    ensureModuleDir(root.value, ID, [])
    const file = moduleFile(root.value, ID, SETTINGS, [])!
    if (existsSync(file) && !within(root.value, realpathSync(file))) return 'The settings file is a link out of the project, so nothing was written.'
    const temporary = `${file}.${process.pid}.tmp`
    writeFileSync(temporary, `${JSON.stringify({ ...held.raw, [key]: value }, null, 2)}\n`)
    renameSync(temporary, file)
    return null
  } catch (error) {
    return `${(error as Error).message} Nothing was changed.`
  }
}

export interface DefaultFile {
  /** Relative to the project. */
  path: string
  space: string[]
  text: string | { why: string }
}

/** Every space's default file that is there, Root first, in the tree's order. */
export function defaultFiles(root: string, tree: readonly SpaceNode[]): DefaultFile[] {
  if (!projectOnTree(root)) return []
  return flatten(rooted(tree)).flatMap(({ node }) => {
    const path = join(moduleDir('.', ID, node.ids)!, DEFAULT_FILE)
    return existsSync(join(root, path)) ? [{ path, space: node.ids, text: readInside(root, path) }] : []
  })
}

/** The folders of the default files that a change may appear in. */
export function defaultFolders(root: string, tree: readonly SpaceNode[]): string[] {
  if (!projectOnTree(root)) return []
  return flatten(rooted(tree)).map(({ node }) => moduleDir(root, ID, node.ids)!).filter((dir) => existsSync(dir))
}
