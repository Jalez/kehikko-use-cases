import { MANIFEST_KIND, PROTOCOL, manifestSchema, type Manifest } from 'kehikot-module-protocol'

import pkg from './package.json'

/*
 * Who this module is. The id names the folder its data is kept in (`modules/use-cases/` in each space's
 * folder under `.kehikot/`), so it never changes.
 */
export const ID = 'kehikot.use-cases'
/** The module's version: package.json's, the one place it is written. A release is tagged with it. */
export const VERSION: string = pkg.version

/**
 * Where this module would like to answer while you run it yourself. Read by
 * `vite.config.ts` and `register.ts`. Modules on a machine sit ten apart, so a
 * drift up from one never lands on a neighbour's number; a host that installs
 * the module hands it a port of its own (`$PORT`).
 */
export const PREFERRED_PORT = 8190

/**
 * What this module says about itself, parsed when imported: a manifest no host
 * would accept fails here, in a test, rather than on somebody's canvas.
 *
 * What is served (`MANIFEST` in doors.ts) is this with `declares.skills` added,
 * because a skill's version follows the origin the process really serves on.
 */
export const DECLARED: Manifest = manifestSchema.parse({
  kind: MANIFEST_KIND,
  protocol: PROTOCOL,
  id: ID,
  name: 'Use Cases',
  version: VERSION,
  /* The format of what this module keeps under `.kehikot/`. Raise it only in
     the release that first writes data an older release cannot read. */
  dataVersion: 1,
  summary: 'The use cases of the space you are in, written in Gherkin: the .feature files your project already has, sorted by space.',
  /* Where a host files this module in its list, most fitting first. The words are `TAGS` in the protocol. */
  tags: ['planning', 'tests'],
  /* Composed into every agent's prompt on the canvas: what this module's presence obliges an agent to do. */
  guidance:
    'This canvas has Use Cases on it: what this space is for, as Gherkin scenarios in the project\'s .feature files. '
    + 'Read them with `read_features` before you change how the space behaves, and keep them true when you do. '
    + 'A file is linked to the space its folder, file name or title is named after; the tag @space:<path of ids> on the line above a Feature links it to any space, and wins.',
  entry: '/app',
  modes: [{ id: 'use-cases', label: 'Use Cases', scope: 'epic' }],
  mcp: {
    url: '/mcp',
    transport: 'http',
    about: 'The use cases of a space, as Gherkin: the Features and Scenarios linked to it and to the spaces under it. Read-only.',
  },
  extensions: { emits: [], consumes: [] },
  /* parts: the page shows the space the person is in, and narrows to the sub-spaces picked in it. */
  reacts: ['parts'],
  declares: {
    protocol: `>=${PROTOCOL} <${PROTOCOL + 1}`,
    /* Only what is called. spaces:read for `spaces.tree`, which spaces there are. checkouts:read for
       `checkouts.list`, the space's own worktree. passage:set for `passage.set`, pointing at a scenario's line. */
    uses: ['spaces:read', 'checkouts:read', 'passage:set'],
    /* The host frames it on its real origin, so its `/api` calls are same-origin and need no CORS header. */
    storage: true,
    prompt: false,
    settings: [
      {
        key: 'featureFiles',
        label: 'Feature files',
        type: 'list',
        default: [],
        description: 'Where this project keeps its .feature files, one path or pattern a line, such as docs/features/**/*.feature. Empty: the test runner\'s config says, or every .feature file git knows is read.',
      },
    ],
  },
  health: '/healthz',
})
