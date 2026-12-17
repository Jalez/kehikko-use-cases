import { afterAll, expect, test } from 'bun:test'

import { EVENTS_PATH, stopWatching, stream, watchFolders } from '../live.ts'
import { cleanProjects, project, write } from './project.ts'

afterAll(() => {
  stopWatching()
  cleanProjects()
})

const until = async (done: () => boolean) => {
  for (let tries = 0; tries < 100 && !done(); tries += 1) await Bun.sleep(30)
  expect(done()).toBe(true)
}

test('a page is told at once, and again when a feature file changes; other files are no news', async () => {
  const dir = project({ 'features/a.feature': 'Feature: A\n' })
  const told: unknown[] = []
  const held = stream('GET', EVENTS_PATH, new URLSearchParams({ projectPath: dir }), (data) => void told.push(data), null)
  if (!held || !('close' in held)) throw new Error('no stream')
  await until(() => told.length === 1)
  watchFolders(dir, [`${dir}/features`])
  /* The system says what happened just before a watch began, too. */
  await Bun.sleep(400)
  const before = told.length
  write(dir, { 'features/notes.txt': 'x' })
  await Bun.sleep(400)
  expect(told.length).toBe(before)
  write(dir, { 'features/a.feature': 'Feature: B\n' })
  await until(() => told.length > before)
  held.close()
})

test('a folder that is not there is no stream', () => {
  expect(stream('GET', EVENTS_PATH, new URLSearchParams({ projectPath: '/not/there' }), () => {}, null)).toBeNull()
})
