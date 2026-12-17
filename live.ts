import { watch, type FSWatcher } from 'node:fs'
import { basename } from 'node:path'

import { events, publish, watching } from 'kehikot-module-protocol/serve'

import { CONFIG } from './find.ts'
import { projectRoot } from './store.ts'

/**
 * Telling the page that a feature file changed, over one held stream, so it never asks on a clock. One topic per
 * project. The folders watched are the ones the last reading found files in, one level each: never the whole
 * project, whose builds and installs are none of this module's news.
 */
export const EVENTS_PATH = '/api/use-cases/events'
export const CHANGED = { changed: 'use-cases' } as const

const topicOf = (project: string): string => `use-cases:${project}`
const SETTLE_MS = 150
const FOLDERS_MAX = 200

const watchers = new Map<string, Map<string, FSWatcher>>()
const settling = new Map<string, ReturnType<typeof setTimeout>>()

function stop(project: string): void {
  for (const watcher of watchers.get(project)?.values() ?? []) watcher.close()
  watchers.delete(project)
}

/** A change in one of the project's folders: news when it could be a feature file, a config, or a new folder. */
export function changed(project: string, name: string | null): void {
  if (watching(topicOf(project)) === 0) return stop(project)
  if (name !== null && basename(name).includes('.') && !name.endsWith('.feature') && !CONFIG.test(basename(name)) && name !== 'settings.json') return
  if (settling.has(project)) return
  settling.set(project, setTimeout(() => {
    settling.delete(project)
    publish(topicOf(project), CHANGED)
  }, SETTLE_MS))
}

/** Watch these folders for the project while a page follows it. Folders already watched are kept, others added. */
export function watchFolders(project: string, folders: readonly string[]): void {
  if (watching(topicOf(project)) === 0) return stop(project)
  const held = watchers.get(project) ?? new Map<string, FSWatcher>()
  watchers.set(project, held)
  for (const folder of folders) {
    if (held.has(folder) || held.size >= FOLDERS_MAX) continue
    try {
      const watcher = watch(folder, (_kind, name) => changed(project, name))
      watcher.on('error', () => {
        watcher.close()
        held.delete(folder)
      })
      held.set(folder, watcher)
    } catch {
      /* A folder that cannot be watched: the page still reads again when it is opened. */
    }
  }
}

export function stopWatching(): void {
  for (const project of [...watchers.keys()]) stop(project)
  for (const timer of settling.values()) clearTimeout(timer)
  settling.clear()
}

/** The doors' `stream` option. It says nothing of the project but that something changed. */
export const stream = events((path, query) => {
  if (path !== EVENTS_PATH) return null
  const project = projectRoot(query.get('projectPath'))
  return project.ok ? { topic: topicOf(project.value), initial: () => CHANGED } : null
})
