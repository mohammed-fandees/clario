# Clario

See what your AI actually built.

Clario reads your project, finds where it starts (routes, commands, bins, exports), follows every call from there, and groups those paths into features. It writes all of it to one portable file, `project.cgraph`. AI agents read that map instead of crawling the whole repo, and you get answers like "what runs when someone logs in?" in a few lines.

> Status: `0.4.x`. The CLI works on JavaScript and TypeScript projects. The visual viewer ships with `clario view`.

**Documentation:** [clario.fandees.tech/docs](https://clario.fandees.tech/docs/) ([العربية](https://clario.fandees.tech/ar/docs/))

## Quick start

Needs Node 22 or newer. Run it in your project folder:

```sh
npx clario scan
```

```
Wrote project.cgraph: 17 functions, 2 actions, 1 feature.
```

Then ask about what it found:

```sh
npx clario context
```

```
# express-auth
javascript · 1 feature · 2 actions

## Auth
- POST /auth/login
- POST /auth/logout

Ask for one with: clario context <feature or action>
```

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

Clario never runs your code. It only reads it.

## See it

```sh
npx clario view
```

Pick an action in the sidebar and its path lights up over the call graph. Step through it with `J` and `K` (or the arrows), play it with `Space`, and read each function's code in the inspector. `O` opens the function in your editor.

Clario starts your editor with `CLARIO_EDITOR`, then `VISUAL`, then `EDITOR`, and falls back to `code`. On Windows `code` is a script and Clario never starts a shell, so point `CLARIO_EDITOR` at the editor's `.exe`.

The viewer reads source files only from inside your project folder.

## What you get

- **Entry points, found for you.** Express routes, Commander commands, `bin` entries in `package.json`, and exported functions nothing else calls each become an *action*.
- **Every call path, in order.** Each action lists its steps as the code runs them, with the arguments each call receives, `await`s, and calls into packages marked `external`.
- **Hidden calls, linked.** Callbacks, functions passed as values, promise chains and event listeners are followed too. Each call says how sure Clario is: `certain`, `likely`, `guess` or `unknown`.
- **Features, grouped.** Actions are grouped by your rules first, then by route prefix (`/auth/*`), then by folder.
- **Noise, left out.** Loggers and small helpers shared by most actions stay out of the paths so the real work shows. Clario lists what it left out.
- **Stable output.** Scanning the same code twice gives the same file, byte for byte, so `project.cgraph` diffs cleanly and is safe to commit.

## Commands

| Command | What it does |
|---|---|
| `clario scan [dir]` | Maps a project and writes `project.cgraph`. `--out <file>` picks where. |
| `clario context [name]` | A short digest of one feature or action: entry point, steps in call order, arguments. With no name, an overview of the project. Made to paste into an AI agent's context. |
| `clario view [file]` | Opens the map in your browser: pick an action, step through its path, read the code. Serves on `127.0.0.1` only. `--port <n>` (default 4310), `--open` to launch the browser. |
| `clario query callers <id>` | Who calls a function. `<id>` can be a plain name if it is unique. `--json` for scripts. |
| `clario query callees <id>` | What a function calls. |
| `clario impact --base <ref>` | Maps the git diff since `<ref>` to the functions it changes, then to the actions and features that run them. `--json` for scripts, `--markdown` for a pull request comment. |
| `clario validate [file]` | Checks a `.cgraph` file against the format. Lists the problems when it isn't valid. |

`context` and `query` read `project.cgraph` from the current folder; pass `--file` (`-f`) to read another one.

Exit codes: `0` ok, `1` the command couldn't do its job, `2` the command line was wrong.

## Use it with an AI agent

Scan once, then point your agent at the map. Add something like this to your `AGENTS.md` or `CLAUDE.md`:

```md
This project has a Clario map. Before changing a feature, run
`npx clario context <feature>` to see its entry points and call paths.
Run `npx clario scan` again after you change how code is wired together.
```

The agent gets the path it needs in a few hundred tokens instead of opening file after file.

## Use it in CI

`clario impact` tells reviewers which actions a pull request touches:

```sh
npx clario impact --base origin/main
```

```
1 file changed, touching 1 function.
Actions: POST /auth/login
Features: Auth
```

`--markdown` prints the same thing as a pull request comment. It opens with a hidden `<!-- clario-impact -->` line, so a job can find its own comment and edit it instead of adding a new one on every push. Actions are grouped by feature:

```md
<!-- clario-impact -->
## Clario impact

1 file changed, touching 1 function.

**`Auth`**
- `POST /auth/login`
```

The list stops at 50 actions ("and 7 more actions in 2 features"), so a huge change never goes over GitHub's comment size limit. `--markdown` and `--json` can't be combined (exit code 2).

### The GitHub Action

To get this comment on every pull request, add a workflow:

```yaml
name: Clario impact
on: pull_request

permissions:
  contents: read
  pull-requests: write

jobs:
  impact:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v7
        with:
          fetch-depth: 0
      - uses: mohammed-fandees/clario/action@<full sha> # clario@0.4.0
```

Pin the action to the full commit SHA of a release, as GitHub advises for third-party actions. Copy the SHA from the release's commit: on the release page (tag `clario@0.4.0`), click the short hash next to the tag and copy the full one from the URL. The comment after it keeps the version readable. The action runs `clario impact --markdown` and keeps **one** comment per pull request: it edits its own comment on every push and only creates one when there is none.

- `fetch-depth: 0` is needed so the base branch is there to compare with. Without it the action stops and says so.
- `pull-requests: write` is the only permission it needs besides `contents: read`.
- On a pull request from a fork the token is read-only, so the action skips the comment and passes. Dependabot's token is read-only too; skip those runs with `if: github.actor != 'dependabot[bot]'` on the job.
- It only edits comments written by `github-actions[bot]` that start with the marker.

| Input | Default | Meaning |
|---|---|---|
| `base` | the pull request's base branch | Branch to compare with. The action uses `origin/<base>`. |
| `version` | `latest` | Which `clario` to run: a version, a tag, or any package spec. Needs `0.4.0` or newer, the first release with `--markdown`. |
| `working-directory` | `.` | Project folder, for a monorepo that keeps the app in a subfolder. |

The only third-party action it uses is `actions/setup-node`, and inputs reach the shell through `env`, never through `${{ }}` inside a script.

## What gets scanned

Every `.js`, `.mjs`, `.cjs`, `.jsx`, `.ts`, `.mts`, `.cts` and `.tsx` file, except `node_modules`, build output, tests and their data (`*.test.*`, `*.spec.*`, `__tests__`, `__mocks__`, `test/`, `tests/`, `fixtures/`), type declarations, and anything your `.gitignore` lists.

## Config

Optional. Put a `clario.config.json` in the project root:

```json
{
  "exclude": ["scripts/**"],
  "aliases": { "~": "src" },
  "maxDepth": 8,
  "features": [{ "name": "Sessions", "actions": ["POST /auth/*"], "icon": "lock" }],
  "noise": { "ignore": ["logger", "metrics"] }
}
```

| Option | Meaning |
|---|---|
| `include`, `exclude` | Gitignore-style patterns. `include` limits the scan to matching files. |
| `aliases` | Bundler aliases that `tsconfig` doesn't know, for module resolution. |
| `maxDepth` | How many calls deep an action goes (default 12). |
| `features` | Your own feature groups. Patterns match action names (`POST /auth/*`) or entry files (`src/billing/*`). They win over the automatic grouping. Add `icon` (`lock`, `user`, `database`, `api`, `clock`, `flow`, `chart`, `card`, `mail`, `file`, `search`, `terminal`, `settings`, `window`, `folder`) to pick the viewer icon; a rule with just `name` and `icon` sets the icon of the feature Clario found under that name. |
| `noise` | Which helpers count as noise: `ignore` words, and the thresholds `minActions` (3), `minShare` (0.6), `maxFanOut` (2) and `maxLines` (20). A helper used by at least `minActions` actions and `minShare` of them, with at most `maxFanOut` callees and `maxLines` lines, is noise. |

It's plain JSON on purpose: Clario doesn't execute config code.

## The `.cgraph` format

One JSON file with the project's functions (nodes), the calls between them (edges), the actions with their ordered steps, and the features. It is the same for every language, versioned on its own (`formatVersion`), and described in full in [docs/SCHEMA.md](docs/SCHEMA.md). Any tool can read it; `@clario/schema` validates it.

## Known limitations

- Calls made through bundler-only aliases (the `aliases` option) aren't linked yet; `tsconfig` / `jsconfig` `paths` are. The import itself still resolves to the right file.
- `impact` can't map files that were deleted, so it lists them and moves on.
- JavaScript and TypeScript only for now. The format is language-neutral, so more languages can plug in.

## Docs

- [User guide](https://clario.fandees.tech/docs/): every command, the viewer, agents, CI and config, with examples. Also [in Arabic](https://clario.fandees.tech/ar/docs/).
- [Architecture](docs/ARCHITECTURE.md)
- [`.cgraph` format](docs/SCHEMA.md)
- [Execution plan](docs/EXECUTION-PLAN.md)
- [Brand](docs/BRAND.md)
- [Releasing](docs/RELEASING.md)
- [Contributing](CONTRIBUTING.md)
- [Security policy](SECURITY.md)

## Develop

Requires Node 22+ and pnpm 11.

```sh
pnpm install
pnpm check      # lint, typecheck, build, test
```

## License

[Apache License 2.0](LICENSE). "Clario" and the Clario logo are trademarks of the project owner and are not covered by the code license. See [TRADEMARKS.md](TRADEMARKS.md) for what you can do with them.
