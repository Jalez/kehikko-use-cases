import type { Reading } from '../read.ts'

/** Which copy of the project the files are from, in words: the page's footer and the door's first line. */
export const copySaid = ({ kind, ref }: Pick<Reading['copy'], 'kind' | 'ref'>): string =>
  kind === 'worktree' ? 'the folder of this space' : kind === 'project' ? 'the project folder' : `the branch ${ref}: the files are not in the project folder`
