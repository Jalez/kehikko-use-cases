import { answered, ask } from 'kehikot-module-protocol/client'

import type { Edit, Note } from '../../store.ts'

/**
 * This module's own `/api`, as the page calls it. `ask` carries the write ticket
 * and turns every failure into one sentence: the server stopped, the server said
 * no (in its own words), or this page is older than its server.
 */
export interface Api {
  read(projectPath: string): Promise<Note[]>
  /** `space`: the ids of the space the person is in, root first; where a new note is filed on the tree of spaces. */
  edit(projectPath: string, edit: Edit, space?: readonly string[]): Promise<Note[]>
}

export const api: Api = {
  async read(projectPath) {
    return answered(await ask<{ notes?: Note[] }>('./api/notes', { query: { projectPath } })).notes ?? []
  },
  async edit(projectPath, edit, space = []) {
    return answered(await ask<{ notes?: Note[] }>('./api/notes', { body: { projectPath, space, ...edit } })).notes ?? []
  },
}
