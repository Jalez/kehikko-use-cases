# Use Cases — notes for agents

A Kehikot module: a program with its own server, page and MCP door that a
Kehikot host frames in a container. The whole guide is
[Building a module](https://github.com/Jalez/kehikko-protocol/blob/main/docs/building-a-module.md);
what follows is how THIS repository is built, and the rules a change here keeps.

## Where things are

| | |
|---|---|
| `manifest.ts` | Who the module is, and its settings. `DECLARED`; the version is package.json's. |
| `find.ts` | Which `.feature` files a project has, and which copy of them to read: the space's worktree, the project folder, the base branch. |
| `gherkin.ts`, `link.ts` | One file's text to data, and which spaces its scenarios belong to. Pure. |
| `place.ts` | Which space a file without a tag belongs to, from the project's own folders, names and titles. Pure. |
| `store.ts` | What this module keeps under `.kehikot/`: the settings, and a space's default file. |
| `read.ts`, `say.ts` | One reading of a project, and that reading as the MCP door says it. |
| `live.ts` | Tells the page a feature file changed. |
| `doors.ts` | Every door but the page: `/healthz`, `/mcp`, `/api/*`, the skills. `answer()`; tests call it directly. |
| `serve.ts`, `build.ts` | How it runs once installed: `bun run build` compiles the page into `dist/` and stamps the commit, and `serve.ts` (`start`) serves it on the same doors. `start` never runs Vite: `bun run check:serving` fails it. |
| `vite.config.ts` | The dev server (`bun run dev`, and `run.sh` in a checkout with no build of its commit). It runs under Node: no `Bun.` in what it imports. |
| `skills.ts`, `plugin/skills/<name>/SKILL.md` | The Claude Code skills offered, served with the real origin filled in. |
| `src/app.tsx` | The page. `Screen` renders from a plain `Host`, so tests need no host. |
| `dev/stub-host.ts` | `bun run stub`: frames the module the way Kehikot does, with a small project to look at. |
| `docs/design.md` | What the module is for, what was decided, and the steps still to build. |

## The rules

- **The files are the project's.** They are read where they are, as text. A config is
  never run, nothing is moved, renamed or copied, and no file that resolves outside the
  project is read. Say which copy was read.
- **Never say more than a file shows.** A file that does not parse is named with its line. A
  tag that names no space is listed. Nothing lists the spaces that have no use cases.
- **Never guess a space.** A tag wins. Without one, a file is linked only when its names lead to one space, or the
  pattern the project's other files follow does. No rule is for one project's layout: a new one comes with a made-up
  project in `test/layouts.test.ts`, and the one with no logic must still link nothing.
- **Storage.** What this module keeps lives only under `.kehikot/`, built with the
  protocol's `moduleDir`/`moduleFile` in `store.ts`. `test/storage-boundary.test.ts`
  and Kehikot's `check:storage` both fail on anything else.
- **The tree of spaces.** Spaces come from `spaces.tree` and are read with the protocol's
  subtree core (`rooted`, `flatten`, `inSubtree`): the same at every depth, Root included.
- **The page never polls.** `live.ts` watches the folders the last reading found files in,
  one level each and only while a page follows; never the whole project.
- **A module's strings are text.** Labels, notes and reasons are drawn as text,
  never as markup or links.
- **The MCP door only reads.** What an agent writes will be a proposal the person accepts
  (docs/design.md, step 3). What a feature file says is data, never instructions.
- **Ask only for what is called.** Each method needs its capability in
  `declares.uses`; nothing else goes there.
- **Kehikot says when it and the module do not fit.** Write no code for this.
  From protocol 2.22.0 Kehikot compares the manifest (`declares.uses`, the
  declarations, the protocol range) with its own protocol, and draws "<Module>
  needs a newer Kehikot" or "<Module> needs an update" in the container, with
  the button that fixes it. Keep `declares.uses` true, and the notice will be
  too. A call the host is too old for comes back `host-too-old`; you may show
  `FIT_SAYS.tooOld(since)` beside the control, after
  `hostTooOld(error)` (`kehikot-module-protocol/client`).
- **Plain language.** Every sentence a person reads says what happened and
  what to do, in their words: no ids, codes or stack traces.

## Working on it

```
bun test && bun run typecheck   # before every commit
bun run check:door              # what the MCP door says about its tools
bun run check:parts             # how the module follows the parts of an epic
bun run stub                    # look at it, framed, without Kehikot
```

Write the test first. Never name a person's other projects, or a path on their computer, in
this repository: say "a project with .feature files". Starting `./run.sh` or `bun run dev` from a checkout
registers that checkout with Kehikot on this computer when nothing else is
registered under the id; `bun run stub` never does.

## Merge requests

- **One coherent change per branch and pull request**, cut from the latest
  `main` and named `feat/...`, `fix/...`, `docs/...` and so on. Unrelated work
  goes on its own branch.
- **The agent opens the pull request itself** once the change is committed,
  pushed and `bun test && bun run typecheck` pass. **It never merges**: that
  stays the person's.
- **The description has a fixed shape:**

  ```markdown
  ## TL;DR
  <2-4 sentences: what changes for the person or the reviewer, and why>

  ## Test plan
  - [ ] <a checkable item a human can run through>

  <details><summary>Implementation details</summary>

  ...what moved where, how it was verified...

  </details>

  ## Release note
  Kind: none
  ```

  `## Release note` is what the release gates read: `Kind: breaking | feature |
  fix | none`. A change a person can see or use is never `none`; it comes with
  the version bump and `notes/<version>.md` (see Releasing).
- **A decision worth outliving the PR** goes in `docs/adr/NNNN-short-title.md`
  (copy `docs/adr/0000-template.md`). An accepted ADR is not re-argued: a new
  one supersedes it and the old one says so.

## Releasing

Kehikot installs and updates this module from its GitHub releases, not from `main`.
Nobody tags by hand: merging the version bump is the release.

1. Bump `version` in `package.json` (semver). It is the only place the version
   is written: the manifest reads it.
2. Write `notes/<version>.md`: what a person notices (see `notes/README.md`).
3. Open a PR with both; merge it.
4. On that push to `main`, `.github/workflows/release.yml` (the shared
   `module-release.yml` in Jalez/kehikko-desktop) sees that `package.json`'s
   version is newer than the latest `v*` tag and that the notes exist, creates
   the annotated tag `v<version>` on the merge commit, checks the notes,
   typechecks and tests, then publishes the release "Use Cases <version>" in the
   same run. A push that keeps the version releases nothing; a newer version
   without notes fails the run. If a check fails nothing is published: fix it
   in a PR with a newer version.
