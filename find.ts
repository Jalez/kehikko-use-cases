import { execFile } from 'node:child_process'
import { existsSync, lstatSync, readdirSync, readFileSync, realpathSync } from 'node:fs'
import { basename, dirname, join, posix } from 'node:path'

import { KEHIKOT_DIR, within } from 'kehikot-module-protocol'

/**
 * Where a project keeps its `.feature` files, and which copy of them to read. Reads names and text only: a
 * config is read as text, never run.
 */

/** Which rule found the files. */
export type Rule = 'setting' | 'config' | 'git' | 'folders'

/** A copy of the project: a folder on disk, or the base branch as git has it. */
export type Copy = { kind: 'worktree' | 'project'; dir: string } | { kind: 'branch'; dir: string; ref: string }

export interface Found {
  copy: Copy
  rule: Rule | null
  /** Relative to the copy, `/` between folders, in path order. */
  files: { path: string; text: string }[]
  /** Files that are there and were not read, each with why. */
  skipped: { path: string; why: string }[]
  /** Configs that were read for the rule, for the watcher. */
  configs: string[]
}

/** At most this many files are read, and none larger: a bound, far above any project's. */
export const FILES_MAX = 2000
export const FILE_BYTES = 1024 * 1024
const CONFIGS_MAX = 40
const OUTPUT_MAX = 256 * 1024 * 1024

const FEATURE = /\.feature$/
export const CONFIG = /^(?:playwright[\w.-]*\.config\.[cm]?[jt]s|cucumber\.(?:[cm]?js|json|ya?ml)|package\.json)$/
const isConfig = (path: string): boolean => CONFIG.test(basename(path))

function git(dir: string, args: string[], input?: string): Promise<Buffer | null> {
  /* A hook or a caller's own repository must not decide which repository this reads. */
  const env: NodeJS.ProcessEnv = { ...process.env, GIT_OPTIONAL_LOCKS: '0' }
  for (const name of ['GIT_DIR', 'GIT_WORK_TREE', 'GIT_INDEX_FILE', 'GIT_PREFIX']) delete env[name]
  return new Promise((resolve) => {
    const child = execFile('git', args, { cwd: dir, env, encoding: 'buffer', maxBuffer: OUTPUT_MAX, timeout: 20_000 }, (error, out) => resolve(error ? null : out))
    child.stdin?.on('error', () => {})
    child.stdin?.end(input ?? '')
  })
}

const listed = (out: Buffer): string[] => [...new Set(out.toString('utf8').split('\0').filter(Boolean))].sort()

/* A space's default file is the store's to read, by its folder. */
const ours = (path: string): boolean => !path.split('/').includes(KEHIKOT_DIR)

/**
 * The first copy that has `.feature` files: the space's own worktree, the project folder, the base branch. With
 * none anywhere, the project folder with no files.
 */
export async function findFeatures(project: string, options: { worktree?: string | null; globs?: readonly string[] } = {}): Promise<Found> {
  const globs = options.globs ?? []
  if (options.worktree && existsSync(options.worktree)) {
    const found = await onDisk({ kind: 'worktree', dir: options.worktree }, globs)
    if (found.files.length || found.skipped.length) return found
  }
  const here = await onDisk({ kind: 'project', dir: project }, globs)
  if (here.files.length || here.skipped.length) return here
  return (await onBranch(project, globs)) ?? here
}

async function onDisk(copy: Extract<Copy, { kind: 'worktree' | 'project' }>, globs: readonly string[]): Promise<Found> {
  const { dir } = copy
  const out = await git(dir, ['ls-files', '-z', '--cached', '--others', '--exclude-standard', '--', '*.feature', '*.config.*', '*cucumber.*', '*package.json'])
  const paths = out ? listed(out).filter((path) => existsSync(join(dir, path))) : [...underFolder(dir, 'features'), ...underFolder(dir, 'tests/features'), ...topConfigs(dir)]
  const read = (path: string): string | { why: string } => readInside(dir, path)
  return chosen(copy, paths, globs, out ? 'git' : 'folders', async (wanted) => wanted.map((path) => [path, read(path)] as const))
}

async function onBranch(project: string, globs: readonly string[]): Promise<Found | null> {
  const ref = await baseRef(project)
  if (!ref) return null
  const out = await git(project, ['ls-tree', '-r', '-z', '--name-only', ref])
  if (!out) return null
  const paths = listed(out).filter((path) => FEATURE.test(path) || isConfig(path))
  const found = await chosen({ kind: 'branch', dir: project, ref }, paths, globs, 'git', (wanted) => blobs(project, ref, wanted))
  return found.files.length ? found : null
}

/** The branch work starts from, as this computer last saw it. */
async function baseRef(project: string): Promise<string | null> {
  const head = (await git(project, ['symbolic-ref', '--quiet', '--short', 'refs/remotes/origin/HEAD']))?.toString('utf8').trim()
  for (const ref of [head, 'origin/main', 'origin/master', 'main', 'master']) {
    if (ref && (await git(project, ['rev-parse', '--verify', '--quiet', `${ref}^{commit}`]))) return ref
  }
  return null
}

type Text = readonly [path: string, text: string | { why: string }]

/** Every file's text at `ref`, in one question to git. */
async function blobs(project: string, ref: string, paths: readonly string[]): Promise<Text[]> {
  /* One name a line: a name with a line break in it cannot be asked for. */
  const askable = paths.filter((path) => !path.includes('\n'))
  if (!askable.length) return []
  const out = await git(project, ['cat-file', '--batch'], askable.map((path) => `${ref}:./${path}\n`).join(''))
  if (!out) return []
  const texts: Text[] = []
  let at = 0
  for (const path of askable) {
    const end = out.indexOf(10, at)
    if (end < 0) break
    const [, type, size] = /^\S+ (\w+) (\d+)$/.exec(out.toString('utf8', at, end)) ?? []
    at = end + 1
    if (size === undefined) continue
    const bytes = Number(size)
    if (type === 'blob') texts.push([path, bytes > FILE_BYTES ? { why: TOO_BIG } : out.toString('utf8', at, at + bytes)])
    at += bytes + 1
  }
  return texts
}

/** The rules, in order, over the names one copy has. The first that gives files wins. */
async function chosen(copy: Copy, paths: readonly string[], globs: readonly string[], last: Rule, texts: (paths: readonly string[]) => Promise<Text[]>): Promise<Found> {
  const all = paths.filter((path) => FEATURE.test(path) && ours(path))
  let rule: Rule | null = null
  let wanted: string[] = []
  let configs: string[] = []
  if (all.length) {
    if (globs.length) {
      wanted = matching(all, globs)
      if (wanted.length) rule = 'setting'
    }
    if (!rule) {
      configs = paths.filter((path) => isConfig(path) && ours(path)).slice(0, CONFIGS_MAX)
      const named = (await texts(configs)).flatMap(([path, text]) => (typeof text === 'string' ? configGlobs(path, text) : []))
      wanted = matching(all, named)
      if (wanted.length) rule = 'config'
    }
    if (!rule) [rule, wanted] = [last, all]
  }
  const found: Found = { copy, rule, files: [], skipped: [], configs }
  for (const [path, text] of await texts(wanted.slice(0, FILES_MAX))) {
    if (typeof text === 'string') found.files.push({ path, text })
    else found.skipped.push({ path, why: text.why })
  }
  if (wanted.length > FILES_MAX) found.skipped.push({ path: wanted[FILES_MAX]!, why: `Only the first ${FILES_MAX} files are read; ${wanted.length - FILES_MAX} more are not shown.` })
  return found
}

/* ------------------------------------------------------------ what a config names */

/**
 * The feature globs a test runner's config names, relative to the project: `features` (and `paths`) as plain
 * strings. What is computed, or built from a variable, is skipped: the next rule applies.
 */
export function configGlobs(path: string, text: string): string[] {
  const name = basename(path)
  const dir = posix.dirname(path)
  const from = (globs: readonly string[]) => globs.filter((one) => one && !one.startsWith('/') && !one.startsWith('!')).map((one) => posix.join(dir, one.replace(/:\d+(?::\d+)*$/, '')))
  if (name.endsWith('.json')) {
    try {
      const json = JSON.parse(text) as Record<string, unknown>
      return from(jsonPaths(name === 'package.json' ? json.cucumber : json))
    } catch {
      return []
    }
  }
  if (name.startsWith('playwright') && !/\bdefineBdd(?:Config|Project)\b/.test(text)) return []
  if (/\.ya?ml$/.test(name)) return from(yamlPaths(text))
  const code = text.replace(/\/\*[\s\S]*?\*\//g, (held, at: number) => (/['"`\w*]$/.test(text.slice(0, at)) ? held : '')).replace(/^\s*\/\/.*$/gm, '')
  const named: string[] = []
  for (const [, value] of code.matchAll(/(?:^|[\s{,])['"]?(?:features|paths)['"]?\s*:\s*(\[[^\]]*\]|'[^'\n]*'|"[^"\n]*"|`[^`$\n]*`)/g)) {
    for (const [, one] of value!.matchAll(/['"`]([^'"`\n$]+)['"`]/g)) named.push(one!)
  }
  return from(named)
}

/** `paths` at the top, or in each profile. */
function jsonPaths(value: unknown): string[] {
  if (!value || typeof value !== 'object') return []
  const held = value as Record<string, unknown>
  const strings = (one: unknown) => (Array.isArray(one) ? one.filter((path): path is string => typeof path === 'string') : typeof one === 'string' ? [one] : [])
  return [...strings(held.paths), ...Object.values(held).flatMap((one) => (one && typeof one === 'object' && !Array.isArray(one) ? strings((one as Record<string, unknown>).paths) : []))]
}

function yamlPaths(text: string): string[] {
  const bare = (value: string) => value.trim().replace(/\s+#.*$/, '').replace(/^(['"])(.*)\1$/, '$2')
  const named: string[] = []
  const lines = text.split('\n')
  lines.forEach((line, at) => {
    const value = /^\s*paths\s*:(.*)$/.exec(line)?.[1]?.trim()
    if (value === undefined) return
    if (value.startsWith('[')) named.push(...value.replace(/^\[|\].*$/g, '').split(',').map(bare))
    else if (value && !value.startsWith('#')) named.push(bare(value))
    else for (let next = at + 1; /^\s*-\s/.test(lines[next] ?? ''); next += 1) named.push(bare(lines[next]!.replace(/^\s*-\s/, '')))
  })
  return named.filter(Boolean)
}

/* ------------------------------------------------------------ globs */

/** The paths one of `globs` names: a file, a folder (everything under it), or a pattern of `**`, `*`, `?` and `{a,b}`. */
export function matching(paths: readonly string[], globs: readonly string[]): string[] {
  const rules = globs.map(globRule)
  return paths.filter((path) => rules.some((rule) => rule.test(path)))
}

function globRule(glob: string): RegExp {
  const clean = posix.normalize(glob.trim()).replace(/^\.\//, '').replace(/\/$/, '')
  let depth = 0
  const body = clean.replace(/\*\*\/|\*\*|[*?{},]|[.+^$()|[\]\\]/g, (held) => {
    if (held === '**/') return '(?:[^/]+/)*'
    if (held === '**') return '.*'
    if (held === '*') return '[^/]*'
    if (held === '?') return '[^/]'
    if (held === '{') return (depth += 1), '(?:'
    if (held === '}') return depth ? ((depth -= 1), ')') : '\\}'
    if (held === ',') return depth ? '|' : ','
    return `\\${held}`
  })
  try {
    return clean === '.' ? /^/ : new RegExp(`^${body}${')'.repeat(depth)}(?:/.*)?$`)
  } catch {
    return /$^/
  }
}

/* ------------------------------------------------------------ files on disk */

const TOO_BIG = 'It is larger than 1 MB, so it was not read.'

/** One file's text, when it resolves inside `root`. A link out of the project is not followed. */
export function readInside(root: string, path: string): string | { why: string } {
  try {
    const real = realpathSync(join(root, path))
    if (!within(realpathSync(root), real)) return { why: 'It is a link to a file outside the project, so it was not read.' }
    if (lstatSync(real).size > FILE_BYTES) return { why: TOO_BIG }
    return readFileSync(real, 'utf8')
  } catch {
    return { why: 'It could not be read.' }
  }
}

/** Outside git: every feature file under one folder. Links are not followed. */
function underFolder(root: string, folder: string): string[] {
  const found: string[] = []
  const go = (path: string, depth: number): void => {
    if (depth > 12 || found.length > FILES_MAX) return
    let entries
    try {
      entries = readdirSync(join(root, path), { withFileTypes: true })
    } catch {
      return
    }
    for (const entry of entries.sort((a, b) => (a.name < b.name ? -1 : 1))) {
      const at = `${path}/${entry.name}`
      if (entry.isDirectory() && entry.name !== 'node_modules') go(at, depth + 1)
      else if (entry.isFile() && FEATURE.test(entry.name)) found.push(at)
    }
  }
  go(folder, 0)
  return found
}

function topConfigs(root: string): string[] {
  try {
    return readdirSync(root).filter((name) => CONFIG.test(name)).sort()
  } catch {
    return []
  }
}

/** The folders whose change can change what was found: each file's, each config's, and the usual places. */
export function foldersOf(found: Found): string[] {
  if (found.copy.kind === 'branch') return []
  const { dir } = found.copy
  const named = [...found.files.map((one) => one.path), ...found.skipped.map((one) => one.path), ...found.configs].map((path) => dirname(path))
  return [...new Set(['.', 'features', 'tests', 'tests/features', ...named])].map((path) => join(dir, path)).filter((path) => existsSync(path))
}
