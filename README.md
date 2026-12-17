# Use Cases — a Kehikot module

Shows the use cases of the space you are in, written in Gherkin and easy to read. It reads the
`.feature` files your project already has, in any project, and sorts them by space. Nothing has to
move or be renamed, and a space without use cases shows nothing to fix.

- **The space's own file first**, then scenarios in other files that name the space, then its
  sub-spaces. Root shows everything, and at the end the features not linked to a space, with why.
- **Steps read as sentences.** Backgrounds, rules, outlines with their examples, tables, doc strings and
  other languages (`# language: fi`) are shown as the file has them.
- **One press to the file.** Pressing a scenario's file and line points the canvas at it.
- **Agents read them too**, with `read_features`.

It does not yet say which scenarios a test covers; that comes next ([docs/design.md](docs/design.md)).

## Linking a feature to a space

Most projects need to do nothing: a file goes to the space its own names lead to.

- **A folder or the file** is named after the space, by its name or its id, at any depth: `features/auth/login.feature`,
  `tests/login/a.feature`, `auth.login.feature`. Capitals, dashes, underscores, spaces and accents make no difference.
- **The title** of the Feature is the space's name. The title of a Rule links the scenarios under it.
- **The pattern the project follows** is learned from the files that fit, and used for the rest: in a project whose
  folders are its spaces, the folder decides. Words beside every name, as in `uc-login.feature`, are learned too. The foot of the page
  says which pattern it found.

A file that fits two spaces is not guessed at. It is at the end of Root, under **Not linked to a space**, with the spaces it fits.

**A tag always wins**, and links what no name does:

| Write | Where | For |
|---|---|---|
| `@space:auth/login` | on the line above a Feature, a Rule or a Scenario | that space; `@space:login` is enough when only one space has the id, and `@space:/` is Root |
| `@journey:auth/recover` | the same | the space `auth`, with the step `recover` shown beside the scenario |
| nothing | `modules/use-cases/use-cases.feature` in the space's folder under `.kehikot/` | a space with no file in the project |

A Feature tagged with a space is that space's own file. One file can hold scenarios of several spaces.

## Which files it reads

The first of these that gives files:

1. the setting **Feature files**, in Kehikot's settings for the module: paths or patterns such as
   `docs/features/**/*.feature`;
2. what the config of cucumber or playwright-bdd names. It is read as text and never run, so a value
   built from a variable is skipped;
3. every `.feature` file git knows, committed or not, ignored ones left out. Outside git: `features/` and
   `tests/features/`.

It reads them from the space's own worktree when Kehikot made one, else from the project folder, else from
the base branch as git has it. The foot of the page says which.

## Skills

- **`/use-cases`**: an agent compares this space's use cases with the code and tells you which are
  missing or out of date. It changes no file until you say so.

## Data

- `<project>/.kehikot/modules/use-cases/settings.json`: the setting above.
- `modules/use-cases/use-cases.feature` in a space's folder under `.kehikot/`: that space's use cases, when you
  or an agent wrote them there. Most projects do not commit `.kehikot/`, so tests run elsewhere do not see it.

## Try it

1. `bun install`, then `bun run stub`: the module, framed the way Kehikot frames it, with a small project.
2. In Kehikot: the modules list › **Install from repository…** › `Jalez/kehikko-use-cases`.

## Development

```
bun test
bun run typecheck
bun run stub           # look at it, framed, without Kehikot
```

How it is built and released, and the rules a change keeps: [CLAUDE.md](CLAUDE.md).
The whole guide: [Building a module](https://github.com/Jalez/kehikko-protocol/blob/main/docs/building-a-module.md).
