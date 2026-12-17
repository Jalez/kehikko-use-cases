import { ChevronRight } from 'lucide-react'
import { useEffect, useRef, useState, type ReactNode } from 'react'

import { CONTENT_SPACES, LIMITS, inSubtree, newsStamp, nodeOf, rooted, spaceIdsOf, type SpaceLike, type SubtreeNode } from 'kehikot-module-protocol'
import { Cover, coverFor, useNews, useServerStanding } from 'kehikot-module-protocol/client/react'

import { copySaid } from '@/copy-said'
import { api as realApi, type Api } from '@/wire/api'
import { useKehikot, type Host } from '@/wire/use-kehikot'

import type { Scenario, Step } from '../gherkin.ts'
import type { Block, Held } from '../link.ts'
import type { Reading } from '../read.ts'

/** The page. Nothing here is written: it shows what the project's files say, for the space the host says. */
export function App() {
  return <Screen host={useKehikot()} />
}

/** Everything drawn, from a plain `Host`, so a test draws it with a made-up context (test/render.test.tsx). */
export function Screen({ host, api = realApi }: { host: Host; api?: Api }) {
  /* What this page's own server last did, learned by every `ask()`: it stopped, or restarted under this page. */
  const server = useServerStanding()
  const [again, setAgain] = useState(0)
  /* The one screen for every not-ready moment: waiting for a host, no host, no project, a stopped server. */
  const cover = coverFor({ ...host, server }, { project: true })
  return (
    <main className="flex h-screen min-w-0 flex-col overflow-auto text-sm">
      {cover ? (
        <Cover state={cover} name="Use Cases" onRetry={() => setAgain((n) => n + 1)} />
      ) : (
        <UseCases key={`${host.projectPath}:${again}`} host={host} api={api} />
      )}
    </main>
  )
}

function UseCases({ host, api }: { host: Host; api: Api }) {
  const projectPath = host.projectPath!
  const space = host.context?.space ?? null
  const at = spaceIdsOf(space).join('/')
  const [held, setHeld] = useState<{ at: string; reading: Reading } | null>(null)
  const [said, setSaid] = useState<string | null>(null)
  /* Readings can overlap (a file saved twice, a space switched): only the last one asked for is shown. */
  const asked = useRef(0)

  const read = () => {
    const turn = (asked.current += 1)
    api.read(projectPath, at ? at.split('/') : []).then(
      (reading) => {
        if (turn !== asked.current) return
        setHeld({ at, reading })
        setSaid(null)
      },
      (error: unknown) => {
        if (turn === asked.current) setSaid(error instanceof Error ? error.message : String(error))
      },
    )
  }
  const latest = useRef(read)
  latest.current = read

  useEffect(() => {
    latest.current()
    return () => {
      asked.current += 1
    }
  }, [at])
  useEffect(() => api.follow(projectPath, () => latest.current()), [api, projectPath])
  useNews(newsStamp(host.context, { topics: [CONTENT_SPACES] }), host.visible, read)

  /* A space switched to keeps the last space's files off the screen until its own are read. */
  const reading = held?.at === at ? held.reading : null
  if (!reading) return said ? <Said>{said}</Said> : <Said>Reading the use cases…</Said>
  return (
    <>
      {said ? <Said>{said}</Said> : null}
      <Reading reading={reading} space={space} point={host.point} />
    </>
  )
}

const Said = ({ children }: { children: ReactNode }) => <p className="text-muted-foreground p-3 text-xs" role="status">{children}</p>

type Point = Host['point']

function Reading({ reading, space, point }: { reading: Reading; space: SpaceLike | null; point: Point }) {
  const view = nodeOf(rooted(reading.tree), space)
  const atRoot = spaceIdsOf(space).length === 0
  const unlinked = atRoot ? reading.unlinked : []
  const any = view !== null && holdsAny(reading, view, space)
  return (
    <>
      <div className="flex min-w-0 flex-1 flex-col gap-4 p-3">
        {reading.settingsProblem ? <p className="text-destructive text-xs">{reading.settingsProblem}</p> : null}
        {!view ? <p className="text-muted-foreground">This space is not in the project any more. Pick another one.</p> : null}
        {view && !any && !unlinked.length ? <Nothing atRoot={atRoot} /> : null}
        {view && any ? <Space reading={reading} node={view} space={space} point={point} top /> : null}
        {unlinked.length ? (
          <Group title="Not linked to a space">
            <p className="text-muted-foreground text-xs">To show a feature in its space, name its file or folder after the space, or write the tag @space: and the space’s id on the line above it.</p>
            {unlinked.map((block) => (
              <div key={block.path} className="min-w-0">
                <FeatureBlock reading={reading} block={block} point={point} />
                {block.why ? <p className="text-muted-foreground pl-5 text-xs break-words">{block.path}: {block.why}</p> : null}
              </div>
            ))}
          </Group>
        ) : null}
        {reading.problems.length ? (
          <Group title="Files not shown">
            <ul className="flex flex-col gap-1 text-xs">
              {reading.problems.map((one) => (
                <li key={one.path} className="break-words">
                  <span className="font-medium">{one.path}{one.line ? `, line ${one.line}` : ''}</span>
                  <span className="text-muted-foreground block">{one.why}</span>
                </li>
              ))}
            </ul>
          </Group>
        ) : null}
        {atRoot && reading.loose.length ? (
          <Group title="Tags that name no space">
            <ul className="flex flex-col gap-1 text-xs">
              {reading.loose.map((one) => (
                <li key={`${one.path}:${one.tag}`} className="break-words">
                  <span className="font-medium">{one.tag}</span> {one.why}
                  <span className="text-muted-foreground block">{one.path}, line {one.line}</span>
                </li>
              ))}
            </ul>
          </Group>
        ) : null}
      </div>
      <footer className="text-muted-foreground border-t px-3 py-1.5 text-xs">
        <p>From {copySaid(reading.copy)}</p>
        {reading.convention ? <p>{reading.convention}</p> : null}
      </footer>
    </>
  )
}

function Nothing({ atRoot }: { atRoot: boolean }) {
  return (
    <div className="text-muted-foreground flex flex-col gap-1">
      <p>{atRoot ? 'No use cases in this project yet.' : 'No use cases for this space.'}</p>
      <p className="text-xs">
        {atRoot
          ? 'They are read from the .feature files of the project. Ask your agent to write some.'
          : 'Ask your agent to write some. If your project has some, name the file or its folder after this space, or write the tag @space: and this space’s id above the Feature.'}
      </p>
    </div>
  )
}

/** Whether a space or anything under it has something to show. Sub-spaces picked together narrow it. */
function holdsAny(reading: Reading, node: SubtreeNode, view: SpaceLike | null): boolean {
  return (shows(view, node) && (reading.spaces[node.ids.join('/')]?.length ?? 0) > 0) || node.children.some((child) => holdsAny(reading, child, view))
}

const shows = (view: SpaceLike | null, node: SubtreeNode): boolean => inSubtree(view, node.ids)

/**
 * One space: its own file, then other files that name it, then each sub-space that has something, the same way at
 * every depth. The space in view is open; those under it are folded.
 */
function Space({ reading, node, space, point, top = false }: { reading: Reading; node: SubtreeNode; space: SpaceLike | null; point: Point; top?: boolean }) {
  const blocks = shows(space, node) ? (reading.spaces[node.ids.join('/')] ?? []) : []
  const own = blocks.filter((block) => block.own)
  const others = blocks.filter((block) => !block.own)
  const children = node.children.filter((child) => holdsAny(reading, child, space))
  const body = (
    <div className="flex min-w-0 flex-col gap-4">
      {own.map((block) => <FeatureBlock key={block.path} reading={reading} block={block} point={point} open />)}
      {others.length ? (
        <Group title={own.length ? 'Also in other files' : 'In the project’s files'}>
          {others.map((block) => <FeatureBlock key={block.path} reading={reading} block={block} point={point} open={!own.length && others.length === 1} />)}
        </Group>
      ) : null}
      {children.length ? (
        <div className="flex flex-col gap-1">
          {children.map((child) => <Space key={child.ids.join('/')} reading={reading} node={child} space={space} point={point} />)}
        </div>
      ) : null}
    </div>
  )
  if (top) return body
  return <Fold label={node.name} note={scenariosSaid(countUnder(reading, node, space))} strong>{body}</Fold>
}

/** The scenarios of a space and everything under it, each once. */
function countUnder(reading: Reading, node: SubtreeNode, view: SpaceLike | null): number {
  const seen = new Set<string>()
  const go = (at: SubtreeNode): void => {
    if (shows(view, at)) for (const block of reading.spaces[at.ids.join('/')] ?? []) for (const one of block.scenarios) seen.add(`${block.path}:${one.index}`)
    at.children.forEach(go)
  }
  go(node)
  return seen.size
}

const scenariosSaid = (count: number): string => `${count} ${count === 1 ? 'scenario' : 'scenarios'}`

function Group({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="flex min-w-0 flex-col gap-1.5">
      <h2 className="text-muted-foreground text-xs font-medium">{title}</h2>
      {children}
    </section>
  )
}

/** A line that opens what is under it. */
function Fold({ label, note, open = false, strong = false, children }: { label: string; note?: string; open?: boolean; strong?: boolean; children: ReactNode }) {
  const [shown, setShown] = useState(open)
  return (
    <div className="min-w-0">
      <button
        type="button"
        aria-expanded={shown}
        onClick={() => setShown(!shown)}
        className="hover:bg-accent focus-visible:outline-ring -mx-1 flex w-[calc(100%+0.5rem)] min-w-0 items-start gap-1.5 rounded-sm px-1 py-1 text-left focus-visible:outline-2"
      >
        <ChevronRight aria-hidden className={`text-muted-foreground mt-0.5 size-3.5 shrink-0 ${shown ? 'rotate-90' : ''}`} />
        <span className={`min-w-0 flex-1 break-words ${strong ? 'font-medium' : ''}`}>{label}</span>
        {note ? <span className="text-muted-foreground mt-0.5 shrink-0 text-xs">{note}</span> : null}
      </button>
      {shown ? <div className="min-w-0 pt-1 pb-2 pl-5">{children}</div> : null}
    </div>
  )
}

/** One Feature, with the scenarios one space holds of it. A file's words are drawn as text, never as markup. */
function FeatureBlock({ reading, block, point, open = false }: { reading: Reading; block: Block; point: Point; open?: boolean }) {
  const feature = reading.features[block.path]!
  return (
    <Fold label={feature.name || block.path} note={scenariosSaid(block.scenarios.length)} open={open} strong>
      <div className="flex min-w-0 flex-col gap-2">
        {feature.description ? <p className="text-muted-foreground whitespace-pre-line break-words">{feature.description}</p> : null}
        {feature.background.length ? <Fold label="Before each"><Steps steps={feature.background} /></Fold> : null}
        <div>
          {block.scenarios.map((held, at) => {
            const scenario = feature.scenarios[held.index]!
            const above = at > 0 ? feature.scenarios[block.scenarios[at - 1]!.index]!.rule : null
            return (
              <div key={held.index}>
                {scenario.rule && scenario.rule !== above ? <h3 className="text-muted-foreground mt-2 text-xs font-medium">{scenario.rule}</h3> : null}
                <ScenarioLine reading={reading} path={block.path} held={held} scenario={scenario} point={point} />
              </div>
            )
          })}
        </div>
      </div>
    </Fold>
  )
}

function ScenarioLine({ reading, path, held, scenario, point }: { reading: Reading; path: string; held: Held; scenario: Scenario; point: Point }) {
  const { copy, defaults } = reading
  /* A space's default file is always on disk, in the project folder; a branch's files are not on disk at all. */
  const onDisk = copy.kind !== 'branch' || defaults.includes(path)
  const where = `${path}:${scenario.line}`
  return (
    <Fold label={scenario.name || `Scenario on line ${scenario.line}`} note={held.step ?? undefined}>
      <div className="flex min-w-0 flex-col gap-2">
        {scenario.description ? <p className="text-muted-foreground whitespace-pre-line break-words">{scenario.description}</p> : null}
        {scenario.before.length ? <Steps steps={scenario.before} /> : null}
        <Steps steps={scenario.steps} />
        {scenario.examples.map((one, at) => (
          <div key={at} className="min-w-0">
            <p className="text-muted-foreground text-xs">{one.name || 'Examples'}</p>
            <Table rows={one.rows} header />
          </div>
        ))}
        {onDisk ? (
          <button
            type="button"
            className="text-muted-foreground hover:text-foreground focus-visible:outline-ring self-start rounded-sm text-left text-xs break-all underline underline-offset-2 focus-visible:outline-2"
            onClick={() => point(passageOf(reading, path, scenario))}
          >
            {where}
          </button>
        ) : (
          <p className="text-muted-foreground text-xs break-all">{where}</p>
        )}
      </div>
    </Fold>
  )
}

/** Where the canvas is pointed: the scenario's own line, or the file when the line is too long to quote. */
function passageOf(reading: Reading, path: string, { from, to, quoted }: Scenario) {
  const dir = reading.defaults.includes(path) ? reading.root : reading.copy.dir
  const whole = quoted.length <= LIMITS.QUOTE
  return { path: `${dir}/${path}`, page: null, from: whole ? from : null, to: whole ? to : null, quoted: whole ? quoted : '', section: null }
}

/** Steps as sentences, the keywords in a quiet column of their own. */
function Steps({ steps }: { steps: readonly Step[] }) {
  return (
    <ol className="grid min-w-0 grid-cols-[auto_minmax(0,1fr)] gap-x-2 gap-y-1">
      {steps.map((step, at) => (
        <li key={at} className="contents">
          <span className="text-muted-foreground">{step.keyword}</span>
          <div className="min-w-0 break-words">
            {step.text}
            {step.docString !== undefined ? <pre className="bg-muted mt-1 overflow-x-auto rounded-sm p-2 text-xs">{step.docString}</pre> : null}
            {step.table ? <Table rows={step.table} /> : null}
          </div>
        </li>
      ))}
    </ol>
  )
}

function Table({ rows, header = false }: { rows: readonly string[][]; header?: boolean }) {
  const [first, ...rest] = rows
  return (
    <div className="mt-1 overflow-x-auto">
      <table className="text-xs">
        {header && first ? <thead><tr>{first.map((cell, at) => <th key={at} className="border px-2 py-0.5 text-left font-medium">{cell}</th>)}</tr></thead> : null}
        <tbody>
          {(header ? rest : rows).map((row, line) => <tr key={line}>{row.map((cell, at) => <td key={at} className="border px-2 py-0.5">{cell}</td>)}</tr>)}
        </tbody>
      </table>
    </div>
  )
}
