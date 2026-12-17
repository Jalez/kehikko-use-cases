#!/usr/bin/env bun
/**
 * A host that is not a host, for looking at this module the way it is used, before you install it in Kehikot:
 *
 *   bun run stub                       # then open the address it prints
 *   STUB_PROJECT=/path/to/a/project STUB_TREE='[{"id":"auth","name":"Auth","children":[]}]' bun run stub
 *
 * It starts this module (`vite`, with `KEHIKOT_ORIGINS` naming the stub and a throwaway registry, so Kehikot never
 * hears of this copy) and serves one page that frames it the way Kehikot does: the greeting with a project and a
 * space, and every message logged. Pick a space with the buttons. Without STUB_PROJECT it makes a small project in
 * the temporary folder (`demo.ts`).
 *
 * Nothing here is shipped, and nothing in `src/` knows it exists. It is no substitute for the real host: install the
 * module there too (README, "Try it").
 */
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { MESSAGE, PROTOCOL } from 'kehikot-module-protocol'
import { originFor } from 'kehikot-module-protocol/serve'

import { PREFERRED_PORT } from '../manifest.ts'
import { DEMO_TREE, demoProject } from './demo.ts'

/* Inside this module's ten-port slot, so it never lands on a neighbour. */
const PORT = Number(process.env.STUB_PORT ?? PREFERRED_PORT + 9)
const STUB = originFor(PORT)
const MODULE = originFor(PREFERRED_PORT)
const PROJECT = process.env.STUB_PROJECT ?? demoProject()
interface Node { id: string; name: string; children: Node[] }
const TREE = (process.env.STUB_TREE ? JSON.parse(process.env.STUB_TREE) : DEMO_TREE) as Node[]
const pathsOf = (nodes: Node[], above: { id: string; name: string }[] = []): { id: string; name: string }[][] =>
  nodes.flatMap((node) => [[...above, { id: node.id, name: node.name }], ...pathsOf(node.children, [...above, { id: node.id, name: node.name }])])

const page = `<!doctype html>
<html><head><meta charset="utf-8"><title>stub host</title>
<style>
  body { font: 13px system-ui; margin: 0; display: grid; grid-template-columns: minmax(0, 1fr) 320px; height: 100vh }
  header { grid-column: 1 / -1; padding: 6px 10px; border-bottom: 1px solid #ccc; display: flex; gap: 8px; flex-wrap: wrap; align-items: center }
  iframe { width: 100%; height: 100%; border: 0 }
  aside { border-left: 1px solid #ccc; overflow: auto; padding: 6px; font: 11px ui-monospace, monospace; white-space: pre-wrap }
</style></head>
<body>
  <header>
    <strong>stub host</strong>
    <span id="where"></span>
    <span>space:</span><span id="spaces"></span>
    <button id="theme">theme</button>
  </header>
  <iframe id="frame" sandbox="allow-scripts allow-forms allow-same-origin" src="${MODULE}/app"></iframe>
  <aside id="log"></aside>
<script>
(function () {
  var frame = document.getElementById('frame');
  var log = document.getElementById('log');
  var paths = [[]].concat(${JSON.stringify(pathsOf(TREE))});
  var at = paths[1] || [];
  var theme = 'light';
  var kept = null;
  function say(line) { log.textContent = line + '\\n' + log.textContent; }
  function context() {
    var last = at[at.length - 1];
    return { epic: at[0] ? at[0].id : null, project: ${JSON.stringify(PROJECT.split('/').pop())}, projectPath: ${JSON.stringify(PROJECT)}, storage: 'tree',
      theme: theme, parts: [], selection: [], space: last ? { id: last.id, name: last.name, path: at, picked: [] } : null };
  }
  function send(message) { frame.contentWindow.postMessage(message, '${MODULE}'); }
  function tell() { send(Object.assign({ type: '${MESSAGE.CONTEXT}', protocol: ${PROTOCOL} }, context())); }
  document.getElementById('where').textContent = ${JSON.stringify(PROJECT)};
  function drawSpaces() {
    var box = document.getElementById('spaces');
    box.textContent = '';
    paths.forEach(function (path) {
      var b = document.createElement('button');
      b.textContent = (path === at ? '✓ ' : '') + (path.map(function (one) { return one.name; }).join(' › ') || 'Root');
      b.onclick = function () { at = path; drawSpaces(); tell(); };
      box.appendChild(b);
    });
  }
  drawSpaces();
  document.getElementById('theme').onclick = function () { theme = theme === 'light' ? 'dark' : 'light'; tell(); };
  frame.addEventListener('load', function () {
    send({ type: '${MESSAGE.HELLO}', protocol: ${PROTOCOL}, session: 'stub', context: context(), state: kept,
      answers: ['state.set', 'passage.set'], header: true });
  });
  addEventListener('message', function (event) {
    if (event.source !== frame.contentWindow) return;
    var d = event.data;
    if (!d || typeof d.type !== 'string') return;
    say(JSON.stringify(d));
    if (d.type !== '${MESSAGE.REQUEST}') return;
    var answer = function (data) { send({ type: '${MESSAGE.RESPONSE}', id: d.id, ok: true, data: data }); };
    if (d.method === 'state.set') { kept = d.params.state; return answer(null); }
    if (d.method === 'passage.set') return answer(null);
    send({ type: '${MESSAGE.RESPONSE}', id: d.id, ok: false, reason: 'unknown-method', error: 'the stub host answers state.set and passage.set' });
  });
})();
</script></body></html>`

const json = (body: unknown) => Response.json(body)

Bun.serve({
  port: PORT,
  hostname: '127.0.0.1',
  async fetch(request) {
    const url = new URL(request.url)
    /* What a module's door asks a host: is this folder a project (2.3.0)? Here, the one project. */
    if (url.pathname === '/host/is-project') {
      const path = url.searchParams.get('path')
      return json(path === PROJECT ? { ok: true, project: true, path } : { ok: true, project: false, why: `${path} is not the stub's project.` })
    }
    /* What the module's server asks: the spaces, and the worktrees made for them. */
    if (url.pathname === '/host/server-ask') {
      const { method } = (await request.json()) as { method: string }
      if (method === 'spaces.tree') return json({ ok: true, data: { tree: TREE } })
      if (method === 'checkouts.list') return json({ ok: true, data: { checkouts: [] } })
      return json({ ok: false, error: `The stub does not answer ${method}.`, reason: 'unknown-method' })
    }
    /* No conversation has a recorded place here. */
    if (url.pathname === '/host/place') return json({ ok: true, place: null })
    return new Response(page, { headers: { 'content-type': 'text/html; charset=utf-8' } })
  },
})

/* Started from a Kehikot terminal, the environment holds that Kehikot's address and launch key. This copy is the stub's. */
const env = Object.fromEntries(Object.entries(process.env).filter(([name]) => !name.startsWith('KEHIKOT_')))
const module = Bun.spawn(['bunx', 'vite'], {
  cwd: `${import.meta.dirname}/..`,
  /* A registry of its own: a module's dev server registers itself, and this one must not land in Kehikot's. */
  env: { ...env, KEHIKOT_ORIGINS: STUB, PORT: String(PREFERRED_PORT), KEHIKOT_MODULES_DIR: mkdtempSync(join(tmpdir(), 'kehikot-stub-registry-')) },
  stdout: 'inherit',
  stderr: 'inherit',
})
const stop = () => {
  module.kill()
  process.exit(0)
}
process.on('SIGINT', stop)
process.on('SIGTERM', stop)

console.log(`stub host: ${STUB}  (framing ${MODULE}/app, project ${PROJECT})`)
