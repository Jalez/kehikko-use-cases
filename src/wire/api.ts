import { answered, ask, subscribe } from 'kehikot-module-protocol/client'

import type { Reading } from '../../read.ts'

/**
 * This module's own `/api`, as the page calls it. `ask` turns every failure into one sentence: the server
 * stopped, the server said no (in its own words), or this page is older than its server.
 */
export interface Api {
  /** `space`: the ids of the space the person is in, root first. It decides which copy of the project is read. */
  read(projectPath: string, space: readonly string[]): Promise<Reading>
  /** Told when a feature file changed, and once as it starts. Returns what stops it. */
  follow(projectPath: string, changed: () => void): () => void
}

export const api: Api = {
  async read(projectPath, space) {
    const { reading } = answered(await ask<{ reading?: Reading }>('./api/use-cases', { query: { projectPath, space: space.join('/') } }))
    if (!reading) throw new Error('Use Cases answered with nothing to show. Reload it.')
    return reading
  },
  follow: (projectPath, changed) => subscribe('./api/use-cases/events', changed, { query: { projectPath } }),
}
