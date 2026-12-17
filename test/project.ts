import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'

import type { SpaceNode } from 'kehikot-module-protocol'
import { spacesTreeResult } from 'kehikot-module-protocol'

/** A throwaway project on disk, and a tree of spaces. */
const made: string[] = []

export function project(files: Record<string, string> = {}): string {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), 'kehikko-use-cases-')))
  made.push(dir)
  write(dir, files)
  return dir
}

export function write(dir: string, files: Record<string, string>): void {
  for (const [path, text] of Object.entries(files)) {
    mkdirSync(dirname(join(dir, path)), { recursive: true })
    writeFileSync(join(dir, path), text)
  }
}

export function git(dir: string, ...args: string[]): string {
  const env: Record<string, string | undefined> = { ...process.env, GIT_CONFIG_GLOBAL: '/dev/null', GIT_CONFIG_SYSTEM: '/dev/null' }
  for (const name of ['GIT_DIR', 'GIT_WORK_TREE', 'GIT_INDEX_FILE']) delete env[name]
  const ran = Bun.spawnSync(['git', '-c', 'user.name=Test', '-c', 'user.email=test@example.com', '-c', 'commit.gpgsign=false', ...args], { cwd: dir, env, stderr: 'pipe' })
  if (ran.exitCode !== 0) throw new Error(ran.stderr.toString())
  return ran.stdout.toString()
}

/** A git project with `files` committed on `main`. */
export function repository(files: Record<string, string>): string {
  const dir = project(files)
  git(dir, 'init', '-q', '-b', 'main')
  git(dir, 'add', '-A')
  git(dir, 'commit', '-q', '-m', 'first')
  return dir
}

export function cleanProjects(): void {
  for (const dir of made.splice(0)) rmSync(dir, { recursive: true, force: true })
}

type Shape = { [id: string]: Shape }
const nodes = (shape: Shape): unknown[] => Object.entries(shape).map(([id, under]) => ({ id, name: id.charAt(0).toUpperCase() + id.slice(1), children: nodes(under) }))

/** `{ auth: { login: {} } }` as `spaces.tree` answers it, through the protocol's own schema. */
export const treeAnswer = (shape: Shape) => spacesTreeResult.parse({ tree: nodes(shape), holds: [] })
export const tree = (shape: Shape): SpaceNode[] => treeAnswer(shape).tree

/** A space with a name of its own, for `spacesTreeResult`. */
export const space = (id: string, name: string, ...children: unknown[]): unknown => ({ id, name, children })
export const named = (...spaces: unknown[]): SpaceNode[] => spacesTreeResult.parse({ tree: spaces, holds: [] }).tree

/** What says a project keeps its data in the tree of spaces: Root's record, as the host writes it. */
export const ON_TREE = { '.kehikot/modules/host/space.json': '{}' }
