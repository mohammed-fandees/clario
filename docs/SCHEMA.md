# `.cgraph` format — v1.5.0

The source of truth is `@clario/schema` ([packages/schema/src/schema.ts](../packages/schema/src/schema.ts)). It ships TypeScript types, a validator (`parseCgraph`) and a standard JSON Schema (draft 2020-12) at `@clario/schema/cgraph.schema.json` for consumers in any language.

A complete, valid example lives in [packages/schema/tests/fixtures/login.cgraph](../packages/schema/tests/fixtures/login.cgraph). It is checked by the test suite, so it never drifts from the schema.

One JSON document, two reading levels:

1. **Summary layer** (`project`, `features`, `actions`, `views`) — small, human-readable IDs. An agent can read just this part and understand what the project does and where each feature starts.
2. **Graph layer** (`modules`, `nodes`, `edges`) — full detail for the viewer, impact analysis and queries.

## Rules

- **Deterministic.** Arrays sorted by `id`; edges sorted by `(from, at)`. Same input, byte-identical output. Diffs in git stay readable.
- **Stable, readable IDs.** Nodes: `path#Symbol.path`. Edges: `e:<hex>`. Actions: `act:…`. Views: `view:…`. Features: `feat:…`. No line numbers in IDs. Special nodes: `path#<module>` (top-level code), `path#<dynamic>` (calls in that module nobody could follow; the edge's `via` holds the callee when it has a name), `pkg:<name>#<export path>` (external, e.g. `pkg:bcrypt#compare`).
- **References by ID, never by array index.** Any slice of the file still makes sense on its own (important for agents and for partial loading).
- **No layout, no source code.** Positions belong to the viewer. Code is read on demand through `span`.
- **Spans** are `[startLine, startCol, endLine, endCol]`; call sites (`edge.at`) are `[line, col]`. Lines 1-based, columns 0-based. Every node needs a span except `external` and `dynamic` ones.
- **Modules outside the project** are referenced, not listed: `pkg:<name>` for dependencies, `unresolved:<specifier>` for imports that could not be resolved.
- **Closed objects.** Unknown keys are errors, so generator bugs surface early. Keys starting with `x-` are always allowed for extensions.

## What `parseCgraph` checks

| Check | Issue kind | Example message |
|---|---|---|
| Version gate | `version` | `/formatVersion` is 2.0.0, but this reader supports 1.x only |
| Structure (JSON Schema) | `schema` | `/nodes/2/span` is required |
| Unique ids | `reference` | `/edges/3/id` duplicates id "e:1a2b" |
| Cross-references | `reference` | `/edges/0/to` points to unknown node "…" |
| Action integrity | `reference` | `/actions/0/steps/3/edge` connects "…", which is not in the action's nodes |
| Feature ↔ action agreement | `reference` | `/actions/0/feature` is "feat:account", but feature "feat:auth" lists this action |
| Spans run forward | `reference` | `/nodes/2/span` ends at 2:0, before it starts at 10:5 |
| Edge ids are the hash | `reference` | `/edges/3/id` is "e:ffff", but an edge id is "e:" plus the start of the sha1 of from\|to\|kind\|at |
| Stats match section sizes | `reference` | `/stats/edges` is 40, but there are 4 edges |

The ordering rules ("Deterministic" above) are what a writer must do; `parseCgraph` does not check them.

Issues carry a JSON Pointer `path`, are reported once per path, and are sorted by path.

## Enumerations

| Field | Values |
|---|---|
| `node.kind` | `function`, `method`, `callback`, `constructor`, `module-init`, `external`, `dynamic` |
| `node.modifiers` | `static`, `get`, `set`, `private` |
| `node.tags` | `utility`, `entry`, `test`, `generated`, `deprecated`, or a namespaced custom tag `x-<namespace>:<tag>` |
| `edge.kind` | `call`, `new`, `passes` (function passed as value), `invokes` (runs a function it was given; from the caller itself when the code that runs it is outside the project), `then`, `event`, `next` (a middleware hands the request over to what runs after it; since 1.3), `renders` (a component renders another; `args` are its props, each with its name in `param`; since 1.4), `dynamic` |
| `edge.confidence` | `certain`, `likely`, `guess`, `unknown` |
| `trigger.kind` | `http`, `cli`, `event`, `ui`, `cron`, `bin`, `export`, `test` |
| `feature.source` | `config`, `route-prefix`, `directory`, `community`, `ai` |
| `feature.icon` | `lock`, `user`, `database`, `api`, `clock`, `flow`, `chart`, `card`, `mail`, `file`, `search`, `terminal`, `settings`, `window`, `folder`. Optional, set from `clario.config.json` (since 1.1). Without it a viewer picks one from the feature's name. |
| `import.kind` | `esm`, `cjs`, `dynamic` |

## Project packages

`project.packages` (since 1.2) lists the workspace packages that hold scanned files, sorted by `folder`:

```json
"packages": [
  { "name": "@acme/app", "folder": "packages/app" },
  { "name": "@acme/engine", "folder": "packages/engine" }
]
```

- `name` is the `name` field of the package's `package.json`. `folder` is where that `package.json` sits, relative to the scanned folder, with `/` separators; `.` is the scanned folder itself. A file belongs to the nearest package above it.
- Folders never hold an absolute path or a `.`/`..` segment, so a map can be committed or shared without the path of the machine that made it. `parseCgraph` rejects any other folder.
- Readers use it to tie a call into `pkg:<name>#<export>` to the function in the project that the export names, without reading the project's files. The map then answers the same from any folder.
- A writer at 1.2 or later always writes the field, `[]` when no `package.json` holds a scanned file. When it is absent, the map comes from an older writer: a reader may look for the `package.json` files itself, and should say so when it can't find them rather than return fewer callers.

## Views

A long path is split into views (since 1.5): parts with a name of their own, such as a component or a hook, each told once however many paths lead into it.

```json
"views": [
  { "id": "view:RefundDialog", "name": "RefundDialog", "entry": "src/orders/refund-dialog.tsx#RefundDialog", "nodes": ["…"], "steps": ["…"] }
]
```

- An action's path, or another view's, leads into a view with an ordinary step to its `entry`, and stops there: the view's `nodes` and `steps` say what happens inside.
- `entry` is listed in the `nodes` of every path that leads into it. To find what runs a function, look in the views too, then for the paths that lead into them.
- `combined(path, views, edges)` in `@clario/schema` puts the views back in place, all or some of them, and gives the path as it would be without any.
- The field is left out when no path is long enough to be split.
- `sharedViews(doc)` names the views that belong to the app more than to a page, for readers to list apart.

## More than one way in

`action.also` (since 1.5) lists the other functions that start the same action, such as ten fields whose `onChange` all call `patch`. The steps are told from `entry`; the functions in `also`, and what they run, are in `nodes`.

## Middleware

What a request passes through before its handler is on the action's path (since 1.3). `entry` stays the handler; the steps begin at the first middleware, and a `next` edge joins each one to the function after it:

```json
"entry": "src/routes/auth.js#logout",
"steps": [
  { "edge": "e:9c01", "depth": 1 },
  { "edge": "e:8645", "depth": 1 },
  { "edge": "e:41d2", "depth": 2 }
]
```

Here `e:9c01` is a call `requireUser` makes, `e:8645` is `requireUser` → `logout` with kind `next`, and `e:41d2` is a call `logout` makes.

- A path starts at the `from` of its first `next` step, or at `entry` when it has none. `chainOf` in `@clario/schema` returns the whole order.
- A middleware has one `next` edge for each different function that follows it anywhere in the project. Only the action's steps say which one belongs to a path, so never follow `next` edges from the graph alone.
- `next` edges have no `at`.

## Imports

`module.imports` has one entry per `(from, kind)` pair, in the order the file first imports it. `names` are the names taken from the source module, sorted:

| Source | `names` | `kind` |
|---|---|---|
| `import x from 'a'` | `["default"]` | `esm` |
| `import { a, b as c } from 'm'` | `["a", "b"]` (original names, not local aliases) | `esm` |
| `import * as ns from 'm'`, `export * from 'm'` | `["*"]` | `esm` |
| `import 'm'` | `[]` (side effect only) | `esm` |
| `const { a } = require('m')`, `require('m').a` | `["a"]` | `cjs` |
| `const m = require('m')` | `["*"]` | `cjs` |
| `await import('m')` | `["*"]` | `dynamic` |

Type-only imports and exports are left out: they don't exist at runtime. `module.exports` lists runtime names only; `module.exports = value` and `export = value` appear as `default`.

## What an edge means

`edgeBehavior(kind)` in `@clario/schema` answers this for readers:

| `follow` | Kinds | Meaning |
|---|---|---|
| `always` | `call`, `new`, `invokes`, `then`, `event`, `renders`, `dynamic` | execution moves along it wherever it is |
| `on-path` | `next`, and any kind this version doesn't know | follow it only where an action's `steps` list it |
| `never` | `passes` | a function is handed over, nothing runs |

`via` says more about some edges: the name of an `event`, what a `dynamic` call is made on, and for `invokes` the prop a function was given as, `onClick`, which is what runs it.

## Edge ID

`e:` + at least 4 hex chars of `sha1(from|to|kind|at)`, lengthened only on collision. Short for tokens, stable across runs. `at` is `line:col`, or empty when the edge has no call site. `parseCgraph` recomputes the hash and rejects an id that is not a prefix of it.

## Versioning

- `formatVersion` follows semver, independent of package versions.
- **Minor** (1.0 → 1.1): new optional fields or new enum values. **Major**: renames, removals, new required fields, changed meaning.
- A reader accepts any `1.x`. For a newer minor than it knows, `parseCgraph` returns `compatibility: "newer-minor"`: unknown keys and enum values are tolerated (treat them as opaque), while required fields, types and references are still enforced.
- A different major is rejected with a `version` issue. Migrations between majors will be added when a second major exists.

## Size

A TypeScript monorepo of 110,000 lines gives a map of about 16 MB, and a denser one of 154,000 lines about 56 MB, most of it the graph layer. Agents should not read a file like that: `clario context` and `clario query` print the part one question needs. A big map is no reason to shrink the format.
