# Clario

See what your AI actually built.

Clario scans a codebase, finds its entry points, traces every call path, groups them into features, and writes a portable `.cgraph` map. AI agents read the map instead of the whole repo. A viewer that lights up one path at a time is on the way.

> Status: `0.1.0`, the first release. The CLI works on JavaScript and TypeScript projects. The viewer is not built yet.

## Try it

Needs Node 22 or newer.

```sh
npx clario scan
```

That reads the project in the current folder and writes `project.cgraph` next to it. Clario never runs your code; it only reads it.

```sh
npx clario view                                       # open the map in your browser
npx clario context auth                              # a short digest of the "auth" feature
npx clario query callers signToken --json            # who calls signToken
npx clario impact --base origin/main                 # what a branch touches
npx clario validate                                  # is project.cgraph well formed
```

### Commands

| Command | What it does |
|---|---|
| `clario scan [dir]` | Maps a project and writes `project.cgraph` (`--out` to choose where). Scanning the same code twice gives the same file, byte for byte. |
| `clario validate [file]` | Checks a `.cgraph` file against the format. Exit code 0 when it is valid, 1 with the problems listed when it isn't. |
| `clario view [file]` | Serves the map and the viewer on `127.0.0.1` (`--port`, default 4310; `--open` to launch the browser). Pick an action, step through its path, read the code. `O` opens the function in your editor: set `CLARIO_EDITOR` (or `VISUAL` / `EDITOR`), default `code`. On Windows use the `.exe`, since `code` is a script and clario never starts a shell. |
| `clario query callers\|callees <id>` | Lists who calls a function, or what it calls. `<id>` can be a plain name if it is unique. `--json` for scripts and agents. |
| `clario context [name]` | Prints a compact digest of one feature or action: entry point, steps in call order, arguments. With no name, an overview of the project. Made to paste into an AI agent's context. |
| `clario impact --base <ref>` | Maps the git diff since `<ref>` to the functions it changes, then to the actions and features that run them. Good for a CI comment. |

Exit codes: `0` ok, `1` the command couldn't do its job, `2` the command line was wrong.

### What gets scanned

Every `.js`, `.mjs`, `.cjs`, `.jsx`, `.ts`, `.mts`, `.cts` and `.tsx` file, except `node_modules`, build output, tests and their data (`*.test.*`, `*.spec.*`, `__tests__`, `__mocks__`, `test/`, `tests/`, `fixtures/`), type declarations, and anything your `.gitignore` lists.

Entry points come from Express routes, Commander commands, `bin` entries in `package.json`, and exported functions nothing else calls.

### Config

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
| `features` | Your own feature groups. Patterns match action names (`POST /auth/*`) or entry files (`src/billing/*`). They win over the automatic grouping. Add `icon` (`lock`, `database`, `api`, `clock`, `card`…) to pick the viewer icon; a rule with just `name` and `icon` sets the icon of the feature Clario found under that name. |
| `noise` | Which helpers count as noise and stay out of the paths: `ignore` words, and `minActions`, `minShare`, `maxFanOut`, `maxLines`. |

It's plain JSON on purpose: Clario doesn't execute config code.

## Known limitations

- Calls made through bundler-only aliases (the `aliases` option) aren't linked yet; `tsconfig` / `jsconfig` `paths` are. The import itself still resolves to the right file.
- `impact` can't map files that were deleted, so it lists them and moves on.
- JavaScript and TypeScript only.

## Docs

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
