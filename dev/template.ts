import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

/**
 * The template's own id, which `bun run rename` replaces everywhere but here. A module still
 * carrying it was never named, and is never registered with Kehikot: not by `register.ts`, and not
 * by a start (`offTheRegistry`). No command line here, so the starts can import it.
 */
export const TEMPLATE_ID = 'kehikot.example'

/** Whether `id` is still the template's own: a module that was never renamed. */
export function unrenamed(id: string): boolean {
  return id === TEMPLATE_ID
}

/**
 * A start of the template that was never renamed registers nowhere real: its registry is a
 * throwaway folder of its own, as `bun run stub`'s is. Otherwise its first start (`serves()` in
 * vite.config.ts, `run()` in serve.ts) would put "Example" on somebody's canvas under an id every
 * unrenamed copy shares. Called before either claims a port; the folder made, or null for a
 * module that has its own name, which is left alone.
 */
export function offTheRegistry(id: string, env: Record<string, string | undefined> = process.env): string | null {
  if (!unrenamed(id)) return null
  const dir = mkdtempSync(join(tmpdir(), 'kehikot-template-registry-'))
  env.KEHIKOT_MODULES_DIR = dir
  console.log(`${id} is still the template, so it is not registered with Kehikot. Name the module first: bun run rename <name>`)
  return dir
}
