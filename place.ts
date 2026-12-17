import { flatten, spaceSaid, type SubtreeNode } from 'kehikot-module-protocol'

import type { Feature } from './gherkin.ts'

/**
 * Which space a file without a tag belongs to, worked out from how the project itself names and places its
 * files: its folders, its file name and its titles against the spaces' ids and names. What most linked files do
 * is the project's pattern; it settles a file that fits two spaces, and refuses one that fits by half. Where
 * neither settles it, nothing is linked. Pure. docs/design.md, "Without a tag".
 */

export interface Candidate {
  path: string
  feature: Feature
  /** The spaces its Feature is tagged with: nothing to work out, but it shows what the project does. Null: untagged. */
  tagged: readonly string[] | null
}

/** Where a file goes by its names. Neither: they say nothing. */
export interface Placed {
  space: SubtreeNode | null
  /** Why a file that fits something is linked to nothing. */
  why: string | null
}

export interface Places {
  files: Map<string, Placed>
  /** The spaces one title is the name of. */
  titled: (title: string) => SubtreeNode[]
  /** How the project's files are linked by their names, in one sentence. Null when none are. */
  convention: string | null
}

type Kind = 'folder' | 'name' | 'title'
/** One place in a file's path or title that is a space's name. */
interface Spot {
  kind: Kind
  nodes: SubtreeNode[]
  /** It names the space's parents too: `auth-login`. */
  whole: boolean
  affix: Affix | null
}
interface Affix {
  kind: Kind
  before: string[]
  after: string[]
}
interface Seen {
  file: Candidate
  spots: Spot[]
  /** The folders that could have named a space and do not. */
  strange: string[]
  node: SubtreeNode | null
  why: string | null
}

/** A pattern is learned from at least this many files, and from more than half of those that are linked. */
const ENOUGH = 3
/** A title longer than this is a sentence, not a name with a word beside it. */
const WORDS_MAX = 8
/** Folders named after what is in them, in every project that has tests, and so never after a space. */
const FOR_TESTS = /^(?:features?|tests?|specs?|scenarios?|e2e|gherkin|cucumber|bdd|acceptance|behaviou?rs?)$/

/** A name as words, so `Sign up`, `sign-up`, `sign_up` and `signUp` are one. Any script; accents make no difference. */
function wordsOf(text: string): string[] {
  const plain = text.normalize('NFKD').replace(/[\u0300-\u036f]/g, '').normalize('NFC')
  return plain.replace(/([\p{Ll}\p{N}])(\p{Lu})/gu, '$1 $2').toLowerCase().match(/[\p{L}\p{M}\p{N}]+/gu) ?? []
}

const keyOf = (node: SubtreeNode): string => node.ids.join('/')
export const isUnder = (node: SubtreeNode, above: SubtreeNode): boolean => node.ids.length > above.ids.length && above.ids.every((id, at) => node.ids[at] === id)
const has = (nodes: readonly SubtreeNode[], node: SubtreeNode): boolean => nodes.some((one) => keyOf(one) === keyOf(node))
const alone = (nodes: readonly SubtreeNode[]): SubtreeNode[] => nodes.filter((node, at) => nodes.findIndex((one) => keyOf(one) === keyOf(node)) === at)

/** The spaces by what they are called: by id and by name, alone and with their parents. */
function namesOf(nodes: readonly SubtreeNode[]) {
  const alones = new Map<string, SubtreeNode[]>()
  const paths = new Map<string, SubtreeNode[]>()
  const add = (to: Map<string, SubtreeNode[]>, key: string, node: SubtreeNode): void => {
    if (key) to.set(key, alone([...(to.get(key) ?? []), node]))
  }
  for (const node of nodes) {
    for (const called of [node.ids, node.path.map((one) => one.name)]) {
      add(alones, wordsOf(called.at(-1)!).join(''), node)
      for (let from = called.length - 2; from >= 0; from -= 1) add(paths, called.slice(from).flatMap(wordsOf).join('-'), node)
    }
  }
  return (words: readonly string[]): { nodes: SubtreeNode[]; whole: boolean } | null => {
    const one = alones.get(words.join('')) ?? []
    const path = paths.get(words.join('-')) ?? []
    return one.length || path.length ? { nodes: alone([...one, ...path]), whole: one.length === 0 } : null
  }
}

/** `03 - Search` is in third place; its name is Search. */
const unnumbered = (words: string[]): string[] => {
  const from = words.findIndex((word) => !/^\p{N}+$/u.test(word))
  return from > 0 ? words.slice(from) : words
}

export function place(files: readonly Candidate[], root: SubtreeNode): Places {
  const spaces = flatten(root).map((one) => one.node).filter((node) => node.ids.length > 0)
  const called = namesOf(spaces)
  const match = (words: string[]) => called(words) ?? called(unnumbered(words))

  /* The texts of a file that can name a space. `auth.login` is one name when a space is called so, else two. */
  const parts = (text: string): string[][] => {
    const whole = wordsOf(text)
    return match(whole) || !text.includes('.') ? [whole] : text.split('.').map(wordsOf)
  }
  const textsOf = (file: Candidate): { kind: Kind; words: string[]; folder: number }[] => {
    const folders = file.path.split('/')
    const name = folders.pop()!.replace(/\.feature$/, '')
    return [
      ...folders.flatMap((text, at) => parts(text).map((words) => ({ kind: 'folder' as const, words, folder: at }))),
      ...parts(name).map((words) => ({ kind: 'name' as const, words, folder: -1 })),
      { kind: 'title' as const, words: wordsOf(file.feature.name), folder: -1 },
    ].filter((one) => one.words.length > 0 && !(one.kind === 'folder' && FOR_TESTS.test(one.words.join(''))))
  }
  const texts = new Map(files.map((file) => [file, textsOf(file)]))

  /* A folder that holds every file tells none of them apart, unless the spaces under it are named in it. */
  const [outer] = new Set(files.map((file) => (file.path.includes('/') ? file.path.split('/')[0]! : null)))
  const holdsAll = outer != null && files.every((file) => file.path.startsWith(`${outer}/`))
  const outerSpaces = holdsAll ? (match(wordsOf(outer))?.nodes ?? []) : []
  const outerIsSpace = [...texts.values()].flat().some((one) => one.folder !== 0 && match(one.words)?.nodes.some((node) => outerSpaces.some((above) => isUnder(node, above))))
  const says = (one: { kind: Kind; folder: number }): boolean => !(holdsAll && one.folder === 0 && !outerIsSpace)

  const affixes = affixesOf([...texts.values()].flat().filter(says), match)
  const seen = files.map((file): Seen => {
    const spots: Spot[] = []
    const strange: string[] = []
    for (const text of texts.get(file)!) {
      if (!says(text)) continue
      const found = match(text.words)
      if (found) {
        spots.push({ kind: text.kind, ...found, affix: null })
        continue
      }
      const learned = affixes.filter((one) => one.kind === text.kind).flatMap((affix) => {
        const core = coreOf(unnumbered(text.words), affix)
        const inside = core && match(core)
        return inside ? [{ kind: text.kind, ...inside, affix }] : []
      })
      if (learned.length) spots.push(...learned)
      else if (text.kind === 'folder') strange.push(text.words.join('-'))
    }
    const narrowed = narrow(spots)
    const fits = fitsOf(narrowed)
    return { file, spots: narrowed, strange, node: file.tagged === null && fits.length === 1 ? fits[0]! : null, why: null }
  })

  /* What the linked files do. A tagged file counts too, whether its names follow its tag or not. */
  const spacesOf = (one: Seen): SubtreeNode[] => (one.file.tagged ? spaces.filter((node) => one.file.tagged!.includes(keyOf(node))) : one.node ? [one.node] : [])
  const by = (one: Seen, kind: Kind): boolean => spacesOf(one).some((node) => one.spots.some((spot) => spot.kind === kind && has(spot.nodes, node)))
  const byPath = (one: Seen): boolean => spacesOf(one).some((node) => namedInPath(one, node) && spaces.every((above) => !isUnder(node, above) || namedInPath(one, above)))
  const linked = () => seen.filter((one) => one.node !== null || one.file.tagged?.length)
  const most = (follows: (one: Seen) => boolean): boolean => {
    const all = linked()
    const count = all.filter(follows).length
    return count >= ENOUGH && count * 2 > all.length
  }
  const nested = most(byPath) && seen.some((one) => byPath(one) && spacesOf(one).some((node) => node.ids.length > 1))
  const kinds = (['folder', 'name', 'title'] as const).filter((kind) => most((one) => by(one, kind)))
  const usual = new Set(seen.filter(byPath).flatMap((one) => one.strange))

  for (const one of seen) {
    if (one.file.tagged !== null) continue
    if (one.node) {
      const { node } = one
      const halfway = nested && node.ids.length > 1 && !one.spots.some((spot) => (spot.whole && has(spot.nodes, node)) || spot.nodes.some((above) => isUnder(node, above)))
      if (!halfway || one.strange.every((folder) => usual.has(folder))) continue
      one.node = null
      one.why = `It is named after ${spaceSaid(node.path)}, but it is not in that space’s folder, as the other files are.`
      continue
    }
    const fits = fitsOf(one.spots)
    if (fits.length < 2) continue
    const ways = nested ? [['folder', 'name'] as Kind[]] : kinds.map((kind) => [kind])
    const settled = alone(ways.flatMap((way) => fits.filter((node) => one.spots.some((spot) => way.includes(spot.kind) && has(spot.nodes, node)))))
    if (settled.length === 1) one.node = settled[0]!
    else one.why = `It fits more than one space: ${listed(spaces.filter((node) => has(fits, node)).map((node) => `${spaceSaid(node.path)} by its ${WORD[one.spots.find((spot) => has(spot.nodes, node))!.kind]}`))}.`
  }

  return {
    files: new Map(seen.filter((one) => one.file.tagged === null).map((one) => [one.file.path, { space: one.node, why: one.why }])),
    titled: (title) => match(wordsOf(title))?.nodes ?? [],
    convention: seen.some((one) => one.node) ? said() : null,
  }

  function said(): string {
    const all = linked()
    const follow = (words: string, how: (one: Seen) => boolean): string => `Files are linked to spaces by ${words}: ${all.filter(how).length} of the ${all.length} linked files follow this.`
    if (nested) return follow('their path, which follows the tree of spaces', byPath)
    const [kind] = [...kinds].sort((a, b) => all.filter((one) => by(one, b)).length - all.filter((one) => by(one, a)).length)
    if (!kind) return 'Files are linked to spaces where a folder, a file name or a title is the space’s name. They follow no one pattern.'
    const following = all.filter((one) => by(one, kind))
    const affix = affixes.find((affix) => affix.kind === kind && following.filter((one) => one.spots.some((spot) => spot.affix === affix)).length * 2 > following.length)
    const beside = affix ? [affix.before.length ? `“${affix.before.join(' ')}” before it` : '', affix.after.length ? `“${affix.after.join(' ')}” after it` : ''].filter(Boolean).join(' and ') : ''
    return follow(`${PATTERN[kind]}${beside ? `, with ${beside}` : ''}`, (one) => by(one, kind))
  }
}

const WORD: Record<Kind, string> = { folder: 'folder', name: 'file name', title: 'title' }
const PATTERN: Record<Kind, string> = { folder: 'the folder they are in', name: 'their file name', title: 'the title of the Feature' }

const SAID_MAX = 4
const listed = (names: readonly string[]): string => (names.length > SAID_MAX ? `${names.slice(0, SAID_MAX).join(', ')} and ${names.length - SAID_MAX} more` : names.join(', '))

/** The spaces one name is of, said when there are several. */
export const severalSaid = (nodes: readonly SubtreeNode[]): string => listed(nodes.map((node) => spaceSaid(node.path)))

const namedInPath = (one: Seen, node: SubtreeNode): boolean => one.spots.some((spot) => spot.kind !== 'title' && has(spot.nodes, node))

/**
 * One name can be of several spaces (`admin` in two). Another name in the file can say which: one that only some
 * of them have, or a parent's.
 */
function narrow(spots: readonly Spot[]): Spot[] {
  return spots.map((spot) => {
    let { nodes } = spot
    const others = spots.filter((one) => one !== spot)
    for (const other of others) {
      const both = nodes.filter((node) => has(other.nodes, node))
      if (both.length && both.length < nodes.length) nodes = both
    }
    if (nodes.length > 1) {
      const parents = nodes.map((node) => alone(others.flatMap((one) => one.nodes).filter((above) => isUnder(node, above))).length)
      nodes = nodes.filter((_, at) => parents[at] === Math.max(...parents))
    }
    return { ...spot, nodes }
  })
}

/** Every space the file fits; of a space and one under it, the one under it. */
function fitsOf(spots: readonly Spot[]): SubtreeNode[] {
  const all = alone(spots.flatMap((spot) => spot.nodes))
  return all.filter((node) => !all.some((one) => isUnder(one, node)))
}

/** The words an affix leaves, or null when the text does not have it. */
function coreOf(words: readonly string[], { before, after }: Affix): string[] | null {
  const to = words.length - after.length
  if (to <= before.length) return null
  return before.every((word, at) => words[at] === word) && after.every((word, at) => words[to + at] === word) ? words.slice(before.length, to) : null
}

/**
 * The words a project writes beside every space's name (`uc-login`, `login-page`): beside the names of at least
 * `ENOUGH` spaces, and in more than half of the texts that have those words. A word that is itself a space's name
 * is never one: `auth-cart` is about both.
 */
function affixesOf(texts: readonly { kind: Kind; words: string[] }[], match: (words: string[]) => { nodes: SubtreeNode[] } | null): Affix[] {
  const distinct = [...new Map(texts.map(({ kind, words }) => [`${kind} ${words.join(' ')}`, { kind, words: unnumbered(words) }])).values()]
  const found = new Map<string, { affix: Affix; cores: Set<string> }>()
  for (const { kind, words } of distinct) {
    if (words.length < 2 || words.length > WORDS_MAX || match(words)) continue
    for (let from = 0; from < words.length; from += 1) {
      for (let to = words.length; to > from; to -= 1) {
        const [before, core, after] = [words.slice(0, from), words.slice(from, to), words.slice(to)]
        if (!match(core) || (before.length && match(before)) || (after.length && match(after))) continue
        const key = JSON.stringify([kind, before, after])
        if (!found.has(key)) found.set(key, { affix: { kind, before, after }, cores: new Set() })
        found.get(key)!.cores.add(core.join(''))
      }
    }
  }
  return [...found.values()].flatMap(({ affix, cores }) => {
    if (cores.size < ENOUGH) return []
    const having = distinct.filter((one) => one.kind === affix.kind && coreOf(one.words, affix)).length
    return cores.size * 2 > having ? [affix] : []
  })
}
