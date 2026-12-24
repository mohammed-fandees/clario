<p align="center">
  <img src="brand/logo/clario-app-icon.svg" width="96" height="96" alt="Clario" />
</p>

<h1 align="center">Clario — كلاريو</h1>

<p align="center">
  <b>See what your AI actually built.</b><br />
  One map of every entry point and call path in your project,<br />
  for you, your AI agents and the people who review your code.
</p>

<p align="center">
  <a href="https://www.npmjs.com/package/clario"><img src="https://img.shields.io/npm/v/clario?label=npm&color=F5A524" alt="npm version" /></a>
  <a href="https://github.com/mohammed-fandees/clario/actions/workflows/ci.yml"><img src="https://github.com/mohammed-fandees/clario/actions/workflows/ci.yml/badge.svg" alt="CI" /></a>
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-Apache--2.0-0B0E14" alt="License: Apache-2.0" /></a>
  <img src="https://img.shields.io/node/v/clario?color=0B0E14" alt="Node version" />
</p>

<p align="center">
  <a href="https://clario.fandees.tech/docs/quick-start/"><b>Get started</b></a>
  ·
  <a href="https://clario.fandees.tech/docs/">Documentation</a>
  ·
  <a href="https://clario.fandees.tech/ar/docs/">التوثيق بالعربية</a>
  ·
  <a href="https://clario.fandees.tech">Website</a>
  ·
  <a href="packages/cli/CHANGELOG.md">Changelog</a>
</p>

<p align="center">
  <img src="docs/images/banner.png" alt="Clario: see what your AI actually built. The viewer lights the login path of a small app, one call at a time." />
</p>

AI writes code faster than people can read it. After a few sessions it gets hard to answer simple
questions about your own project: what runs when someone logs in? What does this change touch?
Agents hit the same wall and open file after file to rebuild a picture they had yesterday.

Clario builds that picture once. It reads your project, finds where it starts (routes, commands,
bins, files that run by themselves, exports), follows every call from there, and groups those paths into features. It writes all
of it to one portable file, `project.cgraph`, that a person reads in the viewer, an agent reads in
a few lines, and CI reads on every pull request. **It never runs your code.** It only reads it.

## What's new

- **A real `--help`, and `clario --update`** (0.5.3). Every command explains itself with
  examples, and `-h`, `-v` and `clario help <command>` all work. Short options `-o`, `-p`,
  `-b`, `-j` and `-m` join `-f`. `clario --update` installs the latest version from npm.
- **More of your project, mapped** (0.5.2). Scripts that start with a shebang or check
  `require.main === module`, CommonJS libraries, a `bin` that only imports the real entry, and
  routes registered in a loop over a literal list each get their actions. A scan keeps source
  folders named `build`, `out` or `test` below a package root, follows nested `.gitignore`
  files, says what it skipped and warns about a file with a syntax error.
- **Sharper `impact`** (0.5.2). A changed top-level `const`, class or enum maps to the functions
  that read it, and a changed config file is listed instead of ignored.
- **A hardened viewer and output** (0.5.1 and 0.5.2). The viewer serves only files the map lists, sends
  a Content-Security-Policy and caps request bodies; names printed by `context` and `query` are
  escaped; `validate` rejects backward spans and edge ids that are not the edge hash; and a scan
  with thousands of actions is linear.
- **Repeated calls, merged** (0.4.1). When one function calls another several times, the viewer
  draws one arrow with a count. A switch above the map merges calls in a row, or all of them.
- **Agent worktrees stay out of the map** (0.4.1). `.claude/` is skipped, so a scan no longer lists
  every action once per worktree copy.
- **A comment on every pull request** (0.4.0). `clario impact --markdown` and a GitHub Action keep
  one comment per pull request up to date with the actions and features it touches.
- **The viewer** (0.3.0). `clario view` serves the map in your browser (`--open` launches it): pick an action and watch its
  path light up, then press <kbd>O</kbd> to open a function in your editor.
- **Feature icons** (0.2.0). Give a feature an icon in `clario.config.json`, and the viewer uses it.

Every release is in the [changelog](packages/cli/CHANGELOG.md).

## Quick start

Run it in your project folder:

```sh
npx clario scan
```

```
Wrote project.cgraph: 18 functions, 2 actions, 1 feature.
Paths reach 6 of 8 of your own functions (75%). 1 call couldn't be followed.
```

A scan of a big project shows how far it is while it runs.

Then ask about one feature:

```sh
npx clario context auth
```

```
# Auth
Feature · 2 actions · grouped by route prefix

## POST /auth/login
Starts at router.post('/auth/login')$0 (src/routes/auth.js:8)
- router.post('/auth/login')$0 -> AuthService.login (email=req.body.email, password=req.body.password) [await] src/services/auth.js:9
  - AuthService.login -> findByEmail (email) [await] src/repo/users.js:5
  - AuthService.login -> bcrypt compare (password, user.passwordHash) [await, external]
  - AuthService.login -> signToken (payload={ sub: user.id }) src/lib/token.js:5
    - signToken -> jsonwebtoken sign (payload, SECRET, { expiresIn: '1h' }) [external]
Left out as noise: log (src/lib/logger.js:1)
```

The whole login flow, in order, with the arguments each call receives. The
[quick start guide](https://clario.fandees.tech/docs/quick-start/) walks through the rest.

## Features

### Watch a path run

```sh
npx clario view          # prints http://127.0.0.1:4310
npx clario view -o        # also opens it in your browser (--open)
```

Pick an action and its path lights up over the call graph, one call at a time, with the arguments
each function receives. Step with <kbd>J</kbd> and <kbd>K</kbd> or the arrow keys, play it with
<kbd>Space</kbd>, read each function's code beside the map, and press <kbd>O</kbd> to open it in
your editor. A long path starts folded, a few levels deep: open a function with its `+` button, or a
whole level at once. A function that calls a great many shows the ten that do the most, and the rest
behind `39 more`. Press <kbd>/</kbd> to search: it finds
actions and any function by name, class or file, and opens the path that reaches it. When your code
moves on after a scan, the viewer says which files changed, and it takes in a new scan by itself. Drag the edges of the side panels to make them wider or narrower. The viewer
serves on `127.0.0.1` only, and only the files the map lists.

<img src="docs/images/viewer.png" alt="The Clario viewer: the POST /auth/login path lit from the route through AuthService.login to findByEmail, with the function's code and the arguments it received in the side panel" />

### Give your agent the map

`clario context` prints a feature or an action in a few hundred tokens: where it starts, each call
in order, and what it passes along. Give it any other function to see its callers, what it calls and
which entry points reach it. Point your agent at it from `AGENTS.md` or `CLAUDE.md`:

```md
This project has a Clario map. Before changing a feature, run
`npx clario context <feature>` to see its entry points and call paths.
Run `npx clario scan` again after you change how code is wired together.
```

<img src="docs/images/agent-context.png" alt="clario context printing the login path for an agent, next to the AGENTS.md lines that tell the agent to use it" />

### Know what a pull request touches

`clario impact` maps a diff to the functions it changes, then to the actions and features that run
them, uncommitted work included. A changed top-level `const` counts too: the functions that read it
are treated as changed. A changed config file (`package.json`, `.env`, YAML, TOML, other JSON) isn't
mapped, so it is listed on its own line. A changed function that no known path runs is named too, so
"none found" never passes for "safe", and so is an exact copy of it in another file that did not
change with it. In CI, the GitHub Action keeps one comment per pull request and
edits it on every push:

```yaml
- uses: actions/checkout@v7
  with:
    fetch-depth: 0
- uses: mohammed-fandees/clario/action@<full sha> # clario@0.4.1
```

The [CI guide](https://clario.fandees.tech/docs/ci/) has the full workflow, its permissions and how
to pin the action.

Git runs with the project's own git config kept from starting programs: no hooks, filters, fsmonitor
or credential helpers, and no fetches. A partial clone (`--filter`) needs the base's objects already
downloaded.

<img src="docs/images/pr-impact.png" alt="clario impact in the terminal and the same result as a pull request comment: one file changed, touching POST /auth/login in the Auth feature" />

### Hidden calls, linked

Much of the wiring in real code never names the function it runs: callbacks, functions passed as
values, promise chains, event listeners. Clario follows them anyway, and every link says how sure it
is: `certain`, `likely`, `guess` or `unknown`. The viewer draws each one differently, so a guess
always looks like a guess.

<img src="docs/images/hidden-calls.png" alt="A worker's calls drawn with four line styles: solid for certain, dashed for likely, dotted for guess and red dotted for unknown" />

### And the details

- **Entry points, found for you.** Express and Hono routes, Next.js and React Router pages,
  Commander commands, `bin` entries, files that run by themselves and exported functions nothing
  else calls, in ESM or CommonJS, each become an action.
- **Express, the way projects write it.** Routers in other files, in classes or returned by functions,
  handlers wrapped in `asyncHandler`, chained `route()` and routes registered in a loop. The
  middleware a request passes through is on its path, so a change to `requireUser` lists the routes
  behind it.
- **React, screen by screen.** Which component renders which, through `memo`, `forwardRef` and
  `lazy`, and each click or submit that does something as an action of its own. With React Router, every page is
  one too, behind its layouts and guards.
- **Long pages, split.** A page of a thousand steps becomes a short path that leads into views, one per
  big component or hook. `clario context /dashboard` prints the page, `clario context view:WalkInSheet`
  one part of it, and `--whole` all of it in place. In the viewer you go into a view and back, or switch
  the page to combined.
- **Features, grouped.** By your rules first, then by route prefix (`/auth/*`), then by folder,
  where `features/<name>` and `modules/<name>` say it themselves.
- **Noise, left out.** Loggers and small helpers shared by most actions stay off the paths, and
  Clario lists what it left out.
- **Stable output.** The same code gives the same file, byte for byte, so `project.cgraph` diffs
  cleanly and is safe to commit.
- **Ask from the terminal.** `clario query callers` and `callees` answer who calls a function and
  what it calls, with `--json` for scripts.
- **Plain JSON config.** `clario.config.json` sets includes, aliases, feature rules, icons, noise
  thresholds and how long paths are split. Clario never executes config code.
- **An open format.** `.cgraph` has a JSON Schema (in `@clario/schema`, built from the repo) and `clario validate` checks any file
  against it. Any tool can read it.

## Languages

Clario works on JavaScript and TypeScript projects today: `.js`, `.mjs`, `.cjs`, `.jsx`, `.ts`,
`.mts`, `.cts` and `.tsx`. Each language plugs in as an adapter, and every adapter writes the same
`.cgraph` format, so the viewer, `context`, `impact` and CI work the same for every language that
joins.

## Safety

Clario parses your code and never runs it: nothing is executed, imported or evaluated, and that
includes the config file. Everything stays on your machine. There is no account, no upload and no
telemetry, and the map is a file in your repo.

## Install

Needs Node 22 or newer.

```sh
npx clario scan                 # run it without installing
npm install --save-dev clario   # or pin it in the project
clario --update                 # install the latest version from npm
```

## Commands

| Command | What it does |
|---|---|
| [`clario scan [dir]`](https://clario.fandees.tech/docs/scan/) | Maps a project and writes `project.cgraph` (`-o` picks the file). |
| [`clario context [name]`](https://clario.fandees.tech/docs/context/) | A short digest of one feature, action or function, made for an agent's context. |
| [`clario view [file]`](https://clario.fandees.tech/docs/view/) | Serves the map on `127.0.0.1` and prints the address; `-o`/`--open` also opens your browser, `-p` sets the port. |
| [`clario query callers\|callees <id>`](https://clario.fandees.tech/docs/query/) | Who calls a function, and what it calls. |
| [`clario impact --base <ref>`](https://clario.fandees.tech/docs/impact/) | The actions and features a diff touches. `-j`/`--json` or `-m`/`--markdown`. |
| [`clario validate [file]`](https://clario.fandees.tech/docs/validate/) | Checks a `.cgraph` file against the format. |

Run `clario -h` for the commands, `clario <command> -h` (or `clario help <command>`) for one command's
options and examples, `clario -v` for the version and `clario --update` to install the latest one.

Every option, with examples, is in the [documentation](https://clario.fandees.tech/docs/). Known
limits are in the [FAQ](https://clario.fandees.tech/docs/faq/).

---

## Development

> Contributions open once a Contributor License Agreement is in place. Issues are welcome now. See
> [CONTRIBUTING.md](CONTRIBUTING.md).

### Tech stack

| Layer | Choice |
|---|---|
| Language | TypeScript (strict), ESM only |
| Analysis | TypeScript Compiler API for the JavaScript and TypeScript adapter |
| Format | JSON Schema and validator in [`@clario/schema`](packages/schema) |
| Viewer | React 19, Zustand, ELK for layout, Shiki for code |
| Build | pnpm workspaces, Turborepo, tsdown, Vite |
| Tests | Vitest, fast-check, Playwright |
| Quality | Biome, Lefthook, Commitlint |
| Releases | Changesets, published from GitHub Actions with npm provenance |

### Getting started

Requires Node 22+ and pnpm 11.

```sh
pnpm install
pnpm check      # lint, typecheck, build and test
```

### Scripts

| Command | What it does |
|---|---|
| `pnpm build` | Builds every package |
| `pnpm test` | Unit, integration and browser tests |
| `pnpm typecheck` | Type checks every package |
| `pnpm lint` | Biome lint and format check |
| `pnpm format` | Applies Biome's fixes |
| `pnpm check` | The full gate: lint, typecheck, build and test |
| `pnpm changeset` | Records a change to a package for the next release |

### Project structure

```
packages/
├── schema/        # @clario/schema: the .cgraph format, its types, JSON Schema and validator
├── core/          # @clario/core: linking, entry points, features, noise, impact, serializer
├── lang-js/       # @clario/lang-js: the JavaScript and TypeScript adapter
├── detectors/     # @clario/detectors: one plugin per library (Express, Hono, React, Next.js…)
├── viewer/        # @clario/viewer: the React app, shipped inside the CLI
├── host-bridge/   # @clario/host-bridge: the contract between the viewer and its host
└── cli/           # clario: the command line, published to npm
action/            # The GitHub Action
fixtures/          # Small real projects, one concern each, used by the tests
tooling/           # Shared config and the workspace boundary check
docs/              # Architecture, format, brand and release notes
```

The viewer never imports the analyzer. It reads `.cgraph` through `@clario/schema` only, and
`tooling/workspace-check` enforces every package boundary in CI.

### Documentation

- [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md): the packages, the pipeline and how calls are
  resolved.
- [docs/SCHEMA.md](docs/SCHEMA.md): the `.cgraph` format, field by field.
- [docs/EXECUTION-PLAN.md](docs/EXECUTION-PLAN.md): the roadmap and the engineering rules.
- [docs/BRAND.md](docs/BRAND.md): the name, logo, colour, type and voice.
- [docs/RELEASING.md](docs/RELEASING.md): versioning and the release process.

### Releases

Semantic Versioning, through Changesets. Merging to `main` opens a version pull request, and merging
that publishes to npm with provenance and tags the release. See
[docs/RELEASING.md](docs/RELEASING.md) and the [changelog](packages/cli/CHANGELOG.md).

## License

[Apache License 2.0](LICENSE). "Clario" and the Clario logo are trademarks of the project owner and
are not covered by the code license. See [TRADEMARKS.md](TRADEMARKS.md).
[CONTRIBUTING.md](CONTRIBUTING.md) · [SECURITY.md](SECURITY.md)
