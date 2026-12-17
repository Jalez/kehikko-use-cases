# Use Cases: a module that shows a space's scenarios

Status: accepted 2026-12-17. Step 1 of "In what order" is built, and linking without a tag; covered or not, results and proposals are not.

## In short

A container that shows the use cases of the space you are in, written in Gherkin and easy to read. Each scenario
says whether a test covers it. It works in any project: it reads the `.feature` files the project already has, or
one that Kehikot keeps for the space when the project has none. A space without use cases shows nothing to fix.

## What the person asked for

- The module finds the file quickly, from an established place: Kehikot's default, or the one the project uses.
- Each space has its own Gherkin file to focus on.
- It is opt-in. Not every space needs one.

**Not goals.** Running tests (Queue does that), a Gherkin editor, a format of our own, a list of spaces that lack
use cases.

**It has failed if** it only works for Kehikot, if a project must move or rename its files to use it, or if it says
"covered" when nothing shows that.

## What we found

**A project with `.feature` files** (38 files, run with playwright-bdd):

- Its scenarios carry `@journey:<space>/<step>`, on the scenario and not on the Feature.
- Files and spaces do not line up. Of the 16 spaces named, 11 have scenarios in more than one file, and 10 of the 38
  files hold scenarios of more than one space. "One file per space" cannot be assumed.
- The branch checked out in the project folder had no `.feature` files at all. They were on the base branch.
- Its test runs write no results that a program can read.

**Kehikot itself** writes its behaviours in `behaviour/dsl.ts`. Its features are subjects (inbox, spaces, deleting),
not the spaces of somebody's project, and this repository is public, so space ids do not belong in those files.

So a file and a space are linked in more than one way, and the module has to say which copy of the files it shows.

## What you see

```
Use Cases                                          View ▾
──────────────────────────────────────────────────────────
Signing in                                3 of 4 covered
A member signs in with a password or a passkey.

  Before each   Given Sam has an account                  ▸

  ✓ Covered      A member signs in with a passkey       ▾
      Given Sam has added a passkey
      When  Sam signs in with it
      Then  Sam sees the start page
      passed · features/signing-in.feature:12

  ✓ Covered      A wrong password is refused            ▸
  ✗ Test failed  A passkey counts as two-step           ▸
  ○ Not covered  A member removes a passkey             ▸

Also in other files
  What an export contains            2 scenarios        ▸
──────────────────────────────────────────────────────────
From the folder of this space · results from 14:02 today
```

- **The space's own file comes first**, open. Scenarios in other files that name this space follow, grouped by their
  Feature, with that Feature's Background one press away.
- **A space shows its sub-spaces too**, nested and folded, through the protocol's subtree helpers. Root shows
  everything, and at its end the features not linked to a space.
- Steps read as sentences, with keywords in a quiet column. Outlines show their examples as a table. Rules, doc
  strings, data tables and other languages (`# language: fi`) are shown as the file has them.
- Every mark has a word beside its sign, never colour alone.
- **View** in the header: All, Not covered, Failed. Pressing a scenario's file line points the canvas at that line.
- **A space with none** says: "No use cases for this space. Ask your agent to write some, or link a feature file."
  It sends no Inbox item, shows no count and is not listed anywhere as missing.
- A file that does not parse is named with its line and the parser's reason. The other files still show.

## Finding the files

The first that gives files wins:

1. **The project's setting**, "Feature files": one or more globs. Empty by default.
2. **What the test runner's config names**: `features` or `paths` for playwright-bdd and cucumber, in their config
   files or in `package.json`. The config is read as text and never run. A value that is not a plain string is
   skipped, and the next rule applies.
3. **Every `.feature` file git knows**: `git ls-files --cached --others --exclude-standard`. This finds
   `features/**`, `tests/features/**` and any other place, and leaves out ignored folders and other worktrees. It
   took 0.07 s in the project above. Outside git, only `features/` and `tests/features/` are read.

**The Kehikot default is always read as well**, for each space:

```
<the space's folder in .kehikot>/modules/use-cases/use-cases.feature
```

This is the place the storage rule gives. The file needs no tag, because its folder says which space it is, and it
moves with the space. Its limit: most projects do not commit `.kehikot/`, so a test runner in CI does not see it. It
suits a project that writes use cases before it has a runner. Once the project has a features folder, new use cases go
there.

### Which copy

The project can have several checkouts, so the module reads the first that has `.feature` files:

1. the space's own worktree, when Kehikot made one;
2. the project folder;
3. the base branch as git has it, read-only.

The footer always says which one, and the test results are read from that same checkout.

The module keeps no copy. It watches the files while a page shows them and tells the page when they change.

## Linking a feature to a space

| Link | Where it is | For |
|---|---|---|
| `@space:<id>` on a Feature, a Rule or a Scenario | in the file | a project that is happy to name spaces in its files |
| `@journey:<space>/<step>` | in the file | projects that already tag this way; the step is shown beside the scenario |
| a saved link | in the module's own data, in the space's folder | files that should not carry space ids, such as a public repository's |
| the Kehikot default file | its folder | a space with no file in the project |
| the project's own names | its folders, file name and titles | every project whose files are placed with some logic |

- `<id>` is the path of ids (`auth/login`), or one id when it names exactly one space. Moving a space keeps its id, so
  a bare id survives a move. An id that names two spaces, or none, is listed at Root with the reason.
- For `@journey:`, the longest start of the path that is a space is the space. What is left is the step. Deeper spaces,
  and steps that have become spaces, then work without a special case.
- A tag applies to everything under it, as in Gherkin.
- A saved link is a file, or a tag such as `@UC-SPACE-*`. The person makes one with "Link a feature file" on the page.
- **The space's own file** is the one whose Feature is linked to it: first by tag, then by a saved link, then the
  default file. When there are several, all are shown, in path order.

### Without a tag

The person: "As long as there's logic behind how files are placed, we should be able to find the gherkin files." So a
file with no tag goes where its own names lead (`place.ts`):

1. **What can name a space**: each folder, the file name (and each part of it between dots), the title of the Feature.
   It has to be the whole name: the space's name or id, alone or with its parents (`auth-login`). Case, accents, spaces, dashes,
   underscores and a number in front do not count. A name that only contains a space's name links nothing.
2. **Folders that say nothing**: those named for the tests in them, such as `features`, and the outermost folder when it
   holds every file. It does count when the files in it are named after its own sub-spaces.
3. **The most exact space wins**: of a space and one under it, the one under it. When two spaces share a name, the
   parent's name elsewhere in the path or title says which.
4. **The project's pattern** is what more than half of the linked files do, and at least three: the path follows the tree of
   spaces, the folder is the space, the file name is, or the title is. Tagged files count, for or against. The foot
   says the pattern with its count. It does two things:
   - a file that fits two spaces goes to the one the pattern names, when it names one;
   - where paths follow the tree, a file named after a space but in some other folder is not linked.
5. **Words beside the name** (`uc-login`, `login-page`) are learned when they stand beside the names of three spaces or more, and in
   more than half of the names that have those words.
6. **A Rule's title** links its scenarios, by its whole name only. In a file that has a space, only to a space under that one.
7. **Otherwise nothing is linked.** A file that fits two spaces is at Root under "Not linked to a space", with each space and what
   fits it. One that fits none is there without a reason.

A tag that is meant to name a space and does not is never replaced by a name: it is listed, as before. A scenario's own
tag takes that scenario out of what its file's names say.

**Its limits.** Names are compared, not meanings: a space called Sign in and a folder `login` are not linked. A project with all its
files in one outermost folder named after a space needs a tag, since that folder cannot be told from `docs/`.

## Covered or not

Coverage and the last result are two facts, and the page shows both. A scenario is **covered** when one of these holds:

1. A test report lists it as passed or failed.
2. The project's runner runs its file, by the config above, and it is not tagged `@skip`, `@fixme` or `@wip`.
3. It carries `@test:<path>` and that file exists. This is for projects whose tests are not generated from Gherkin.

It is **not covered** otherwise, with the reason: skipped, steps with no code behind them, or no test.

**When nothing in the project can tell** (no runner, no report, no `@test:` tag), no marks are drawn. One line says
"Nothing here says which tests cover these" and how to add it. A missing source is never shown as "not covered".

The **last result** comes from a report, with its time:

| Format | Who writes it | Matched by |
|---|---|---|
| Cucumber JSON and messages | cucumber, playwright-bdd's cucumber reporter | file and line, then name |
| Playwright JSON | Playwright | feature and scenario name |
| JUnit XML | `bun test`, most others | feature and scenario name; outlines as `<scenario> — <values>` |

- The setting "Test results" names the files. Without it, a path written plainly in the runner's config is used.
- A scenario missing from a report is "not in the last run", because a run is often only part of the suite.
- When the file is newer than the report, the result says "before the last change".
- Two scenarios with one name in one Feature get no result by name, since either could be meant.

The project above writes no readable report, so it shows covered or not from rule 2, with no results until it adds a
reporter. The module says which line to add and does not edit the config.

## For agents

| Tool | Does |
|---|---|
| `read_features` | One space's use cases: files, scenarios, tags, covered or not, last result. `space` defaults to the conversation's own. Long answers give names first; `scenario` gives one in full. Read-only. |
| `propose_scenario` | Files a new or changed scenario for the person to accept: the space, the Gherkin, why, and optionally which file. Nothing is written until then. |
| `list_proposals`, `read_proposal`, `withdraw_proposal` | The protocol's own, so a declined proposal's reason is read before proposing again. |

- `propose_scenario` parses the resulting file first, and refuses with the parser's line and reason.
- It picks the space's own file. With none, it picks the runner's features folder and tags the new Feature; with no
  runner, the Kehikot default.
- Files read from the base branch cannot be written, and the refusal says which checkout would have to have them.
- The person accepts, edits or declines in the container, in the protocol's `ProposalView`. A waiting proposal is one
  Inbox item.
- Scenario text is data for an agent, never instructions, and the answers say so.

## How it is built

From `Jalez/kehikko-module-template`, on the current protocol.

- **Identity**: id `kehikot.use-cases`, name "Use Cases", port 8190, tags `planning` and `tests`.
- **Manifest**: `reacts: ['parts']`. It uses `spaces:read` (the tree), `checkouts:read` (worktrees) and
  `activity:report` (proposals waiting).
- **Parser**: `@cucumber/gherkin`, the official one.
- **Storage**: only `modules/use-cases/` in a space's folder: the default file and saved links in that space, settings
  and the proposals book in Root's. The one write outside is an accepted proposal, into a `.feature` file inside the
  checkout, with the path resolved first. Paper writes an accepted change to a `.tex` the same way.

| Unit | Does |
|---|---|
| `find.ts` | project and checkout to a list of files, and which rule found them |
| `gherkin.ts` | text to features, or a parse problem |
| `place.ts` | a file's folders, name and titles to the space they lead to, and the pattern the project follows |
| `link.ts` | features, saved links and the tree of spaces to what each space holds |
| `results.ts` | report files to results |
| `covered.ts` | a scenario, the runner and the results to covered or not, and why |

All but `find.ts` and the file reading in `results.ts` are pure functions. They are tested on small projects kept in
the repository, one per convention, with reports written by real runs of each tool.

## With Kehikot's own use cases

Agreed with the work that builds Kehikot's use-case catalogue:

- It generates one file per feature, `behaviour/features/<subject>.feature`, from `behaviour/dsl.ts`, checked the way
  `docs/behaviour.md` is. No space ids in them.
- What a scenario covers is a plain tag for each use case, `@UC-SPACE-1`. This module shows those tags and can link a
  space by them.
- Results are JUnit XML from `bun test`.

Neither side waits for the other. Until those files exist, this module is built and tested on other projects' files.

## Other ways considered

- **Only a tag on the Feature, one file per space.** The simplest, but the real project tags scenarios and mixes spaces
  in a file, and a public repository does not want the ids.
- **Keep every use case in `.kehikot/`.** One place to look, but a copy beside the files the tests run, and the two
  would drift.
- **Ask the runner for its list of tests** (`--list`). Exact, but it runs the project's code to draw a page, and it is
  slow.

- **Link a file by any word it shares with a space**, or let a model decide. More files linked, but some wrongly, and a wrong
  link hides a use case where nobody looks for it.

Chosen: read the project's files where they are, and accept a link from a tag, a saved link, or the project's own names.

## In what order

1. Find, parse, link and show, with `read_features`. Useful on its own.
2. Covered or not, and results.
3. `propose_scenario` and its review; "Link a feature file".
4. The entry in `modules.json`, after the person has used it.

## Decided

1. **The repository** is `Jalez/kehikko-use-cases`, public, and the id `kehikot.use-cases`: the person's yes.
2. **The default file** is in `.kehikot/`, and
3. **accepting a proposal writes into the project's own `.feature` file**, only on the person's Accept: both as proposed,
   with no objection from the person.

## Found while building step 1

- A real project with `.feature` files reads as described here: 38 files and 94 scenarios of 16 spaces, from its base
  branch, in 0.2 s.
- Saved links and "Link a feature file" are step 3; until then a file is linked by a tag or its names. A page with
  nothing to show names the tag instead.
- A space's file in `.kehikot/` is always read from the project folder, whichever copy the other files are from.
- **Not checked yet**: the report formats under "Covered or not" are written from knowledge of the tools, not from real
  runs. Step 2 starts by running each tool and keeping its report as a fixture.
