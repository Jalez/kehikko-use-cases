import type { SpaceNode } from 'kehikot-module-protocol'

import { findFeatures, foldersOf, type Copy, type Rule } from './find.ts'
import { parseFeature, type Feature } from './gherkin.ts'
import { link, type FeatureFile, type Linked } from './link.ts'
import { defaultFiles, defaultFolders, readSettings } from './store.ts'

/** Everything one project's use cases are, read once: what the page draws and the door says. */
export interface Reading extends Linked {
  tree: readonly SpaceNode[]
  /** The project's real folder. */
  root: string
  /** Which copy of the project the files are from. `dir` is its folder; a branch's files are not on disk. */
  copy: { kind: Copy['kind']; dir: string; ref: string | null }
  /** Which rule found the project's files; null when it has none. */
  rule: Rule | null
  /** By path. A space's default file is here by its path in the project. */
  features: Record<string, Feature>
  /** The paths in `features` that are a space's default file: always in the project folder. */
  defaults: string[]
  problems: { path: string; line: number | null; why: string }[]
  /** A sentence when the settings could not be read. */
  settingsProblem: string | null
}

export interface Where {
  tree: readonly SpaceNode[]
  /** The worktree Kehikot made for the space in view, when there is one. */
  worktree: string | null
}

/** `root` is the project's real folder. The folders are what the page's stream watches. */
export async function readUseCases(root: string, { tree, worktree }: Where): Promise<{ reading: Reading; folders: string[] }> {
  const settings = readSettings(root)
  const found = await findFeatures(root, { worktree, globs: settings.values.featureFiles })
  const problems: Reading['problems'] = found.skipped.map((one) => ({ ...one, line: null }))
  const files: FeatureFile[] = []
  const take = (path: string, text: string | { why: string }, home: string[] | null): void => {
    if (typeof text !== 'string') return void problems.push({ path, line: null, why: text.why })
    const parsed = parseFeature(text)
    if (!parsed.ok) problems.push({ path, ...parsed.problem })
    else if (parsed.feature) files.push({ path, feature: parsed.feature, home })
  }
  for (const file of found.files) take(file.path, file.text, null)
  const defaults = defaultFiles(root, tree)
  for (const file of defaults) take(file.path, file.text, file.space)
  return {
    reading: {
      tree,
      root,
      copy: { kind: found.copy.kind, dir: found.copy.dir, ref: found.copy.kind === 'branch' ? found.copy.ref : null },
      rule: found.rule,
      features: Object.fromEntries(files.map((file) => [file.path, file.feature])),
      defaults: defaults.map((file) => file.path),
      problems,
      settingsProblem: settings.problem ?? null,
      ...link(files, tree),
    },
    folders: [...foldersOf(found), ...defaultFolders(root, tree)],
  }
}
