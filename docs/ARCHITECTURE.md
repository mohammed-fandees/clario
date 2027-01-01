# Clario — Architecture

> **Clario** (CLI `clario`, map file `.cgraph`). See [BRAND.md](BRAND.md) for the naming rationale.

Clario scans a codebase, builds a language-agnostic graph of functions, calls, entry points and features, and writes it to a `.cgraph` file. Two consumers read that file: AI agents / CI (via CLI queries and later MCP), and an interactive dark-mode viewer.

---

## 1. Design principles

1. **One IR, many languages.** Adapters turn source into a neutral *fact set*. Everything after that (linking, entries, features, slicing, impact) is language-agnostic and lives in `core`.
2. **The file is a contract.** `.cgraph` is versioned, validated, deterministic (sorted, stable IDs) so it diffs cleanly in git and never breaks consumers silently.
3. **Pure core, thin shells.** `core` does no I/O. The CLI, viewer server, VS Code extension and MCP server are thin shells around it. This keeps 90% of logic unit-testable without disk or network.
4. **Confidence over false certainty.** Static analysis of JS is undecidable in general. Every inferred edge carries a `confidence` so the UI and agents know what is proven versus guessed.
5. **Layout is a view concern.** Node positions never go into `.cgraph`. The viewer computes layout; the file stays stable across UI changes.

---

## 2. Monorepo structure

pnpm workspaces + Turborepo.

```
clario/
├─ packages/
│  ├─ schema/           @clario/schema      the format: types, JSON Schema, validator, what each kind of edge means
│  ├─ core/             @clario/core        the adapter and plugin contracts, the graph, and what is derived from it: actions, views, features, noise, impact
│  ├─ lang-js/          @clario/lang-js     JS + TS adapter (TypeScript Compiler API)
│  ├─ detectors/        @clario/detectors   plugins: what Clario knows about each library (express, hono, next, react, commander, events…)
│  ├─ cli/              clario              binary: scan, view, query, impact, context, validate
│  ├─ viewer/           @clario/viewer      React app, built to static assets; shipped inside the CLI
│  └─ host-bridge/      @clario/host-bridge viewer <-> host contract
├─ action/              the GitHub Action that comments on pull requests
├─ fixtures/            small real projects used by integration tests (one concern per fixture)
├─ tooling/             shared config, the workspace boundary check, the pipeline's integration tests
├─ .changeset/
└─ .github/workflows/   ci.yml, impact.yml, release.yml
```

Planned, not built: `apps/vscode` (an extension that shows the viewer in a webview, over `host-bridge`), `@clario/mcp` (an MCP server over the same queries) and `@clario/lang-scip` (an adapter that reads SCIP indexes, for Python, Go, C# and Java).

### Dependency rules (enforced in CI by `tooling/workspace-check`)

```
schema  ◄── core ◄── lang-js
   ▲         ▲  ◄── detectors
   │         └──── cli ──► viewer (static assets only)
   └── viewer ──► host-bridge
```

- `schema` depends on nothing internal.
- `core` depends only on `schema`. No `fs`, no `typescript`, no parser.
- Adapters depend on `core` interfaces, never on each other.
- `viewer` depends only on `schema` + `host-bridge`. It never imports `core` (keeps the bundle small and the viewer usable on any `.cgraph` file).
- `cli` is the only package that composes everything.
- What each kind of edge means (is it followed, does it show arguments, what its step says) is one table, `packages/schema/src/edges.ts`. Everything that reads edges asks `edgeBehavior(kind)`, so a new kind is a row there and not a change in `core`, `cli` and `viewer`.

---

## 3. Analysis pipeline

```
discover ─► analyze (adapter) ─► assemble ─► plugins ─► derive ─► emit
 files       functions, calls,    one graph    library     actions    .cgraph
             facts                             edges,      views
                                               entries     features
                                                           noise
```

| Stage | Owner | Output | Notes |
|---|---|---|---|
| **discover** | cli | file list | respects every `.gitignore` (each below its own folder) and the config's include/exclude. Skips `node_modules`, `.git`, `coverage` and tool folders silently; skips `dist`, `build`, `out`, `test`, `tests` and `fixtures` only beside a `package.json`, and says which folders it skipped |
| **analyze** | adapter | `AnalysisResult`: functions, the edges between them, and call-site facts | the whole project in one call, so a call across files is resolved by one type checker |
| **assemble** | core | `Graph` | merges the results of several adapters, sorts them, gives edges their ids |
| **plugins** | detectors | library edges, entries, boundaries | a plugin can take back the adapter's guess about a call it knows |
| **derive** | core | actions, views, features, noise tags, ordered steps | pure functions over `Graph` |
| **emit** | cli | `.cgraph` JSON | sorted, stable ids, a content hash per file |

### Adapter contract (in `@clario/core`)

```ts
export interface LanguageAdapter {
  readonly id: string;                       // "js"
  readonly extensions: readonly string[];    // [".js", ".mjs", ".cjs", ".jsx", ".ts", ".mts", ".cts", ".tsx"]
  readonly layout: ProjectLayout;            // its manifest, the folders and files to skip, its entry module
  declarations(file: string, text: string): Declaration[];  // constants, classes… at the top of a file, for impact
  setup(file: string, text: string): SetupCall[];  // calls made at the top of a file, for impact
  analyze(input: ProjectInput): AnalysisResult;  // tells input.onProgress how far it is
}

export interface AnalysisResult {
  modules: ModuleLinks[];   // imports and exports, no hash yet
  nodes: CgraphNode[];      // functions, plus external, dynamic and module-init nodes
  edges: EdgeDraft[];       // edges without ids
  calls: CallSite[];        // every call as a neutral fact, for plugins
  exported?: Record<string, Record<string, string>>;  // the function behind each export, by module
  programs?: string[];      // files that are programs by their own account
  active?: string[];        // files that do something when they are loaded
}

export function assembleGraph(results: AnalysisResult | AnalysisResult[]): Graph;

```

An adapter analyzes the whole project in one call. For the JS adapter that means one TypeScript program and one checker, so resolving a call across files costs nothing extra. `assembleGraph` merges the results of several adapters, sorts everything into file order, gives each edge its content-hash id, and rejects dangling endpoints or duplicates with a `GraphError` that lists every problem.

Adding a language means one new package implementing `LanguageAdapter` and a line in `LANGUAGES` (`packages/cli/src/languages.ts`), the only place outside an adapter that names one; `tooling/workspace-check` enforces that. Files are given to the adapter of their extension and the results share one graph. `packages/cli/tests/languages.test.ts` runs the CLI's parts with a made-up second language.

Three things are left for the first real second language: a plugin is chosen by package name, and the same name can exist on npm and PyPI, so `pkg:` ids need a registry; `package.json` is still read by name for the project's name and its bins; and the viewer highlights only JavaScript and TypeScript, showing other code as plain text.

---

## 4. Handling the hard parts

### 4.1 Function shapes (JS)
All become a `node` with a `kind`:

Implemented in `@clario/lang-js` (`extractModule`). The test suite in `packages/lang-js/tests/extract.test.ts` is the full specification.

| Source shape | kind | ID (after `path#`) |
|---|---|---|
| `function login() {}` | `function` | `login` |
| `const login = async () => {}` | `function` (+`async`) | `login` (named after the variable) |
| `class Auth { login() {} }` | `method` | `Auth.login` |
| `constructor() {}` | `constructor` | `Auth.constructor` |
| `static create()`, `get user()`, `#hash()` | `method` (+`modifiers`) | `Auth.static:create`, `Auth.get:user`, `Auth.#hash` |
| `handle = () => {}` class field | `method` | `Auth.handle` |
| `Auth.prototype.login = function () {}` | `method` | `Auth.login` |
| `export default function () {}` / `export default {...}` | `function` / `method` | `default`, `default.start` |
| `{ login() {}, ping: () => {} }` | `method` | `api.login`, `api.ping` |
| Inline callback `router.post('/x', auth, (req, res) => {})` | `callback` | `router.post('/x')$0` |
| Wrapped function `const requireUser = createMiddleware(async (c, next) => {})` | `callback` | `requireUser` |
| Function inside a function | any | `setup.helper`, `setup.app.listen()$0` |
| Other anonymous functions (returned, JSX props) | `function` | `setup.fn$0` |
| `(function () {})()` | `function` | `iife$0` |
| Generators | `function` (+`generator`) | — |

Rules behind the IDs:

- **Symbol path, not line numbers**, so editing a file above a function does not change its ID.
- **Callbacks** are named `<callee>(<first string argument>)$<n>`, where `n` counts only inline function arguments. Adding middleware such as `auth` therefore does not rename the handler. Callees are written structurally (`app.route().get`, `items[].map`), never with argument text.
- **A wrapped function** goes by the name its wrapper's result is given: a variable, a property, a class field, `exports.x`. It has to be the first argument and the only function among them, through wrappers in wrappers (`memo(forwardRef(fn))`), and the wrapper a plain call or one on a package (`React.memo`). `items.map(fn)`, `await run(fn)` and `setTimeout(fn)` give back something else, so their callbacks keep the name of the call.
- **Calling or rendering a wrapped function** leads to it: `getUser(1)` on `const getUser = cache(async (id) => …)` and `<Button />` on `const Button = forwardRef(…)`, in any file, `likely` for a call. That holds for wrappers from a package. One of the project is followed through its own code. Not followed: what makes a thing once from the function (`create`, `define…`, `make…`, `build…`: a store, a schema), and a function that only imports a file, which is what `lazy` waits for.
- **A function held by an object** is followed to where the object is made (`packages/lang-js/src/members.ts`): what a hook returns, also through `useMemo` and spreads (`const { can } = useRole()`, `role.can()`); what a context's provider is given (`useContext`); what a store is made of (`useStore((s) => s.show)`, `useStore.getState().show()`). It reads the code and not the types: without the libraries' own types, one spread of an unknown value makes a whole object unknown. These calls are `likely`. A name for what ends something, `const unsubscribe = listen(fn)`, never stands for `fn`.
- **Functions in the options of a call** go by the variable it is kept in: `remove.mutationFn` for `const remove = useMutation({ mutationFn })`, when the object is the only argument. Without a variable they go by the call: `useCreate.useMutation().mutationFn`.
- **Nesting** uses `.`. Members of an exported class or object are `exported`; functions nested inside a function body never are.
- **CommonJS exports** at the top of a file count as exports: the functions in `module.exports = {…}`, `module.exports.x = …` and `exports.x = …` (ids `module.exports.x`, `exports.x`), and the functions a `module.exports = name` or `{ name }` hands out. The `fallback` detector names those actions `x`.
- **Duplicates** in one file (`app.get('/x', …)` twice) get `~2`, `~3` in source order.
- TypeScript overload signatures, abstract members, `declare` functions and type-level code produce no nodes.
- Output is sorted by ID. Parsing is error-tolerant, so a syntax error does not hide the valid functions in the rest of the file.

### 4.2 Calls and indirect calls

Implemented in `@clario/lang-js` (`analyzeProject`); `packages/lang-js/tests/link.test.ts` is the specification. The two rows about events come from the `events` plugin (4.4).

The work is split by question: `names.ts` says what a name stands for (a project function or something from a package), `values.ts` describes each call as facts for plugins, and `link.ts` turns calls into edges. `names.ts` depends on neither of the others, and `values.ts` knows nothing of edges.

| Pattern | Edge | Confidence |
|---|---|---|
| `add(x)`, `this.reset()`, `api.ping()`, `Clock.now()` | `call` to the declaration the checker finds, through imports, `require`, re-exports and object shorthand | certain |
| `store.save()` with the receiver type inferred | `call` | likely in JavaScript, certain in TypeScript (declared types) |
| `all.get(id)?.save()`, `for (const one of all) one.save()`, `(await load()).save()`, `ref.current.save()`: what a built-in type, a ref, state or a context holds | `call` to the method of the type it holds | certain in TypeScript |
| `const m = await import('./file')` and `m.save()`, also taken apart or in `.then((m) => m.save())` | `call` to the export | certain or likely |
| `(ready ? save : skip)()`, also through `const run = ready ? save : skip`; `<Shown />` the same way | `call` or `renders` to each side that is a function of the project | likely for one, guess for several |
| `<Shown />` on `const Shown = Page`, or on what a wrapper of the project or of a package makes of it | `renders` to the component | certain for a package's wrapper, else likely |
| `make(1)(2)` | `call` to `make`, and to the function it gives back | certain, likely |
| `later()` on `const later = debounce(save)`, where `debounce` is from a package | `call` to `save` | likely |
| `user.name` and `user.name = x` on a getter and a setter | `call` to the accessor | certain in TypeScript, likely in JavaScript |
| `one.step()` where classes below the type of `one` replace `step` | `call` to the method of the type, and to each replacement. None for an object seen being made, `new Base().step()`, or for `super.step()` | certain, guess |
| `const Shown = PAGES[kind]` and `<Shown />`, or a component out of a list | `dynamic` to `<dynamic>`, when the components are the project's own | unknown |
| `save.call(self, a)`, `save.apply(self, list)`, `save.bind(self)(a)` | `call` to `save`, with the arguments it gets; none for `apply` | as for `save()` |
| `` sql`select 1` `` where `sql` is the project's own | `call` to `sql`, without arguments | certain |
| `new Store()` | `new` to `Store.constructor`; no edge when the class has none | certain |
| `(() => { … })()` | `call` from the code around it | certain |
| `await x()` | `await: true` on the edge (drives step ordering) | — |
| `bcrypt.compare()` from `import bcrypt from 'bcrypt'` | `call` to external node `pkg:bcrypt#compare` | certain |
| `each(list, log)` or an inline callback | `passes` from the caller to `log`, plus `invokes` from `each` to `log` if `each` calls that parameter | certain / likely |
| `items.map(fn)`, `db.transaction(fn)`, `setTimeout(fn)`, `new Promise(fn)`: nothing in the project is seen running `fn` | `passes`, plus `invokes` from the caller itself to `fn`, with the call's `await` (also through `Promise.all`) | likely; guess when a project function takes `fn` and isn't seen calling it |
| `useQuery({ queryFn: fn })`, `run([fn])`, up to 3 levels deep | `invokes` from the caller to `fn` | guess |
| `process.on('exit', h)` with no matching `emit` in the project | `invokes` from the caller to `h`; `off` and `removeEventListener` give none | guess |
| `counter.next()` where the type was inferred from a function that returns it | `call` to that function | likely |
| `repo.save()` on an interface or abstract class | `call` to the method in each implementing class, subclasses included | likely for one, guess for several |
| `prisma.user.findMany()` on `const prisma = new PrismaClient()` | `call` to `pkg:@prisma/client#PrismaClient.user.findMany`; the result of a default export drops the prefix (`pkg:express#listen`) | likely |
| `p.then(h)`, `.catch(h)`, `.finally(h)` | `then` from the function owning the chain to `h`, positioned at `then`/`catch`/`finally`, so it sorts after the producing call | certain |
| `bus.emit('signup')` and `bus.on('signup', h)` | `event` to `h` with `via: "signup"` | likely when both receivers have the same known type, guess when either is unknown, none when the types differ |
| `obj[key]()`, `import(name)`, `require(name)` | `dynamic` to the module's `<dynamic>` node, with the callee in `via` when it has one | unknown |
| A call to something the project declares, whose code isn't found (`props.onSave()`) | the same, once per caller and callee | unknown |

| `<Dialog title="x" />` where `Dialog` is a component of the project, function or class | `renders` from the component that wrote it, with the props as arguments. Elements (`<div>`) and components of packages give none | certain |
| `<Dialog onSave={save} />`, `<button onClick={save}>`, `<Query>{(data) => …}</Query>`, both sides of `ready ? save : undefined` | `invokes` from the component that wrote it to `save` | likely; guess inside an object, or when the component isn't seen using the prop |

A function given as a prop belongs to the component that wrote the element, not to the one that calls `onSave()`. A shared dialog would otherwise lead every screen that uses it to the handlers of all the others. In the dialog itself the call is not counted as unknown, as long as some element gives the prop.

Every edge carries its call site in `at` and, for calls, the argument text (40 chars at most) mapped to the callee's parameter names (rest parameters included). Top-level code calls from a `<module>` node (`module-init`), added only for modules whose top level calls something. Globals, built-in methods and values of unknown type produce no edge, and neither does a call to a plain parameter: the callers that pass a function account for it. A call inside `list.forEach(([a, b]) => …)`, `list.forEach(({ a, b }) => …)`, `list.forEach((row) => …)` or a `for…of` with the same names, where `list` is an array literal or a variable initialized to one (at most 200 rows), also yields one call fact per row with the names, and `row.a` of a whole row, replaced by the row's values, so `routes.forEach(([method, path, handler]) => app[method](path, handler))` registers every route in the list. Any other list gives no extra facts.

### 4.3 Module resolution
Implemented in `@clario/lang-js` (`resolveModules`); `packages/lang-js/tests/resolve.test.ts` is the specification.

One TypeScript program per project, with the project's own `tsconfig.json` or `jsconfig.json` on top of `moduleResolution: "bundler"`. Aliases (`paths`, `baseUrl`) come from the config nearest to each file that has any, also when it only refers to the one that does (`tsconfig.app.json`), so every app of a monorepo keeps its own `@/`. When a config extends one that is not there, as in a fresh clone of a project on WXT, Nuxt or SvelteKit, whose tools write it, `packages/lang-js/src/written-configs.ts` works the aliases out: `@/`, `~/`, `$lib/` and the like lead to the folder (the config's own, `src` or `app`) where most imports through them find a file. The scan warns about it. That covers ESM, CommonJS `require`, `exports` maps, `paths` aliases, index files and extension probing. The program loads only the scanned files and the types of the language itself (`noResolve`, no `@types`), so large `node_modules` trees cost nothing, and the map is the same whether packages are installed or not. The language's types come with TypeScript (`lib.esnext`, without the DOM) and say what a list, a `Map`, a `Promise` or an `import()` gives back, which is what a call on it needs. `packages/lang-js/src/react-types.ts` holds the few declarations of React that say the same of refs, state and contexts.

Each import specifier resolves in this order:

1. Node built-in (`fs`, `node:fs/promises`) → `pkg:node:<name>`.
2. TypeScript resolution → a project file, or `pkg:<package name>` when it lands in `node_modules`. When only the types of a package resolve, it goes by the package they describe: `@types/express` is `pkg:express`. A project file that isn't in the scanned list (ignored, generated) becomes `unresolved:<specifier>`, so the document never points at a module it doesn't contain.
3. Bundler aliases passed in by the caller (`{ "~": "src" }`, matched exactly or as a `~/` prefix, longest first). They come from `clario.config.ts` for aliases tsconfig doesn't know (Vite/webpack `resolve.alias`).
4. A specifier that is a valid npm name → `pkg:<name>` (the package isn't installed, but the intent is clear).
5. Anything else → `unresolved:<specifier>`. Never a crash.

Computed specifiers (``import(`./${name}.js`)``, `require(path)`) are skipped here; they become `dynamic` edges in M4.

### 4.4 Plugins: libraries and entry points

Everything Clario knows about one library sits in one file of `packages/detectors/src/plugins`. `lang-js` reads the language and `core` works on the graph; neither names a library.

```ts
export interface Plugin {
  readonly id: string;                         // "express"
  readonly packages?: readonly string[];       // runs when a scanned file imports one; left out, always
  link?(input: LinkInput): Links;              // edges it knows about, and calls it claims
  detect?(input: DetectInput): DetectedEntry[];  // where execution starts
  boundaries?(input: LinkInput): string[];     // functions that are a part of their own, for splitting long paths
}
```

- **`link`** runs first, for all plugins. When a call hands a function to code outside the project, the adapter guesses that the caller runs it (an `invokes` edge) and lists it in the call's `handed`. A plugin that knows better *claims* the call, or one argument of it: the guess is taken back and the plugin's own edges take its place. Calls nobody claims keep the guess, so an unknown library still works.
- **`detect`** runs after that, on the finished graph.
- A plugin is chosen by imports, not by `package.json`, so an app inside a monorepo is read the same from the root.
- Plugins never import each other. What they share is in `packages/detectors/src/facts`; `tooling/workspace-check` enforces this.
- Promises (`then`, `Promise.all`) are part of the language and stay in `lang-js`.

To support a library: add its file, list it in `PLUGINS` (`run.ts`), and add a fixture. If that isn't enough, the contract is missing something, and that is what should change.

Plugins never see syntax. Each adapter also returns `calls`: every call site as a language-neutral fact, with the following parts:

- `callee` and `method`.
- `target`: the resolved node, e.g. `pkg:express#Router`.
- `receiverType`: the declared type of the object a method is called on, when known.
- `handed`: the functions it hands over that nothing in the project is seen running.
- `receiver` and `args`, as `ValueRef`s:
  - `binding`: a variable, named by where it is declared and carrying its initializer.
  - `package`: a package export used as is.
  - `call`: for chains.
  - `list`: an array literal, with its items.
  - `object`: an object literal, by property. The props of an element hold what stands inside it as `children`.
  - `parameter`: what the function around the call is given, by function and position.
  - `function` (with `loads` when all it does is import a file: the export it gives, and `file` for the file itself when it is kept whole; `returns` for the function an inline one gives back, `gives` for the object), `string` or `unknown`. Strings built from constants are worked out; a part known only at runtime stays as written (`${config.prefix}/users`).
- `element`: set for markup, which is a call with one `object` of props.
- `callable`: the value behind what is called or rendered, when its name leads to no function (`const Page = memo(View)`).
- `written`: the props of an element as written, for the edge a plugin draws.
- `result`: for a call to a project function, the value it returns, when that can be told.

A name is followed to what it was set to: a variable, an object or class property (also one the constructor sets), an export, or `require('./file')` used in place.

So `users.get('/', list)` on `const users = express.Router()` reads as "a `get` call on a variable created by `pkg:express#Router`", whatever the language.

| Plugin | Applies when | Finds | Trigger |
|---|---|---|---|
| `events` | always | no entries; the `event` edges between `emit` and `on` (4.2) | — |
| `node-bin` | `package.json` has `bin` | each bin file's `<module>` node; for a bin that only imports (`import ./server.js`), the `<module>` node of the nearest imported project file that has one | `bin`, `command` |
| `express` | a file imports `express` | `app.METHOD(path, ...handlers)`, `router.route(path).METHOD(...)`, chained or not; prefixes from `use(prefix, router)`, nested and repeated mounts included; the handler is the last function argument, and what runs before it goes in `before` (see below) | `http`, `method`, `path`; for an error handler `event` with `event: "error"` |
| `hono` | a file imports `hono` or `@hono/zod-openapi` | `app.METHOD(path, ...handlers)` and `app.on(methods, paths, ...handlers)`, chained or not, under the paths of `route(path, app)` and `basePath(path)`. The pattern of a parameter is left out of the name: `/items/:id{[0-9]+}` is `/items/:id`. `app.openapi(createRoute({ method, path, middleware }), handler)` with `{id}` as `:id`, and the handlers of `createHandlers(…)`. `notFound` is `ALL /*` | `http`, `method`, `path`; for `onError` `event` with `event: "error"` |
| `commander` | a file imports `commander` | `.command('add <x>')…action(handler)` on `program` or a `new Command()`. A command of a command goes by both names, `db push`, also when it is made apart and given to `addCommand` | `cli`, `command` |
| `react` | a file imports `react`, `react-dom` or `next` | where an app is mounted, and the events that do something (see below) | `ui`, for an event with `event` |
| `react-router` | a file imports `react-router` or `react-router-dom` | a page per route, from route objects and `<Route>` elements, and each layout | `ui`, for a page with `path` |
| `react-query` | a file imports `@tanstack/react-query` or `react-query` | no entries; what a mutation runs where `mutate` or `mutateAsync` is called on it (see below) | — |
| `next` | a file imports `next` | from where a file is, in the `app` or `pages` folder of a package that uses Next.js: a page per `page` file with its layouts in `before`, each method a `route` file exports, also from another file or under a new name, `error`, `not-found` and `loading` files, each layout, and the middleware. In `pages`: each page behind `_app` and `getServerSideProps`, and `api` files. `[id]` is `:id`, `[...slug]` is `:slug*`, and groups `(shop)` and slots `@side` are left out of the address. `generateMetadata` and the like go in `also` | `ui` with `path`; `http`, `method`, `path`; `event` for errors and the middleware |
| `script` | always, before `fallback` | the `<module>` node of each file that is a program by its own account: it starts with a shebang, or tests whether it is the main module (`require.main === module`, `import.meta.main`, `import.meta.url` against `process.argv`). The adapter reports these as `programs` | `bin`, `command` = the file name without extension |
| `start` | always, before `fallback` | the `<module>` node of each file that does something when it is loaded, that no scanned file imports, and that leads to functions nothing found before it does. So a project whose framework no plugin knows still has paths. The adapter reports such files as `active`: a call made for its effect at the top level (`render(…)`, `Deno.serve(…)`, `process.exitCode = await main()`), or a made thing or handlers as the default export (`export default app`, `export default { fetch }`). A constant made by a call (`const Tabs = forwardRef(…)`) is not one. An `index` or `main` is named with its folder: `send-notification/index` | `bin` |
| `fallback` | always, last | exported functions and methods with no caller in the project, not already found; a guess that top-level code runs one is not a caller | `export` |

**Express and Hono** share `facts/routes.ts`, which knows apps, mounts, order and what runs first; each plugin only says how its framework spells them (`Dialect`): what makes an app, which methods register, how an argument list reads and when a middleware's path covers a route. In Express a path covers all below it; in Hono only with a star at the end (`/admin/*`). An app is named by where it is made, so a chain and the variable it ends up in are the same app.

**Express.** Every registration is resolved to the app or router it is made on, through variables, class properties, factories and parameters: a call inside `addRoutes(router)` counts once for each caller, with what that caller passes. Handlers are read through lists, `bind` and wrappers; for `asyncHandler(list)` the function `asyncHandler` returns runs first, then `list`.

`before` holds the middleware a request passes through, in order: for each router on the way in, each `use(path, fn)` registered earlier whose path covers the route (whole segments, `:id` and `*` match anything), the functions given beside the router where it is mounted, `param` loaders for the parameters in the path, then the route's own middleware. "Earlier" goes by when the code runs: a call inside `useRoutes()` happens where `useRoutes()` is called. Between files with no known order, a middleware is taken to run. Package middleware (`helmet()`, `express.json()`) has no code in the project, so it is not listed.

A function with four parameters given to `use` is an error handler and gets an action of its own, `on error`. Any other function given to `use` that no route comes after answers requests itself (a 404 page, a GraphQL endpoint) and becomes `ALL <path>`. A path nobody can tell is shown as written.

**React.** `createRoot(…).render()`, `hydrateRoot` and `ReactDOM.render` give `App start`. Components behind `memo`, `forwardRef`, `lazy(() => import('./page'))` and `dynamic` of Next.js are rendered like any other. A `useCallback` function runs where it is called or handed over; the guess that the component runs it is taken back, except in a hook, which may return it to code nobody can tell. What `useEffect` is given back is run by the effect, to clean up.

A function given as a prop is linked with `invokes` from the component that writes it, and `via` names the prop, so a step reads "run by onClick" and not as if rendering ran it.

A function given to an `on…` prop is an action, named by its component, the event and what it does: `BookingForm · confirm: reset`. That is the handler's own name, or the first thing it calls when it has none. A name that only says the event again (`handleSubmit`) is left out: `BookingForm · submit`. It must call something of the project or of a library: `() => setOpen(true)` is a detail of the component and stays a step of its path. Handlers of one component that do the same thing on the same event are one action: eleven fields whose `onChange` all call `patch` give one `OrderForm · change: patch`. Its path is told from the first handler, and `also` keeps the others and what they run on the action, so a change to any of them finds it. The merge is never silent: the list shows `×11`, and the first step and `clario context` say where the others are.

**React Query.** `save.mutate(input)` runs what `useMutation` was given, so the edges start at the function that calls `mutate`: `onMutate` first, then `mutationFn`, then `onSuccess`, `onError` and `onSettled` as what runs when it settles. The mutation is found through the hooks that return it (`useCreateItem()`), and a hook's parameter through what its caller gave. The adapter's general guess, that the component runs them as it renders, is taken back. It stays when nobody is seen calling `mutate`, or only another hook is, since what a hook returns can't always be told. Called through a destructured `const { mutate } = …` or handed on as `save.mutate`, a mutation is not followed yet. An action whose handler starts one is named after it: `click: removeItem`, or `confirm: useDeleteRole` for one from a hook.

Calls at one place are ordered by turn: the call itself, what it was given to run, and what runs once it settles.

**React Router.** `createBrowserRouter([…])` and its kin, `useRoutes`, `<Routes>` and `createRoutesFromElements` give a page per route, named by its whole path. The page is the innermost component of the route's element, also through `lazy`, where a file kept whole gives its export `Component`; the layouts and guards around it go in `before`, as middleware does. A layout (the element of a route with children) has an action of its own, `RootLayout · layout`. Redirects have no component, so they are left out.

Plugins run in that order, and each sees what earlier ones found. Later: `fastify`, `koa`, `nestjs` and `yargs`.

Plugin unit tests use hand-written facts, so they stay language-neutral. `tooling/integration` runs the real pipeline (lang-js → `assembleGraph` → `runPlugins`) on the `fixtures/js/detect-*` projects.

### 4.5 Features, slicing and noise

Implemented in `@clario/core` (`derive`, with `sliceFrom`, `findUtilities`, `groupFeatures` and `impact` exported for direct use); `packages/core/tests/derive/` is the specification. Derivation is pure and language-neutral, so it sits beside `assembleGraph` and needs no new package or layer.

- **Action** = one detected entry + its forward slice. The slice follows `call`, `new`, `invokes`, `renders`, `then`, `event` and `dynamic` edges. `passes` only hands a function over, so it is not followed; the `invokes` edge from the function that runs it carries the step. An `invokes` edge into another action's entry is not followed: `app.post('/login', handler)` sets the handler up, and the handler runs in its own action. When the entry has middleware (`before`), the path starts at the first one and a `next` edge leads from each to the one after it, down to the entry; `derive` adds those edges. `next` is only followed along the action's own chain, since a shared middleware leads to every route behind it. What a middleware calls comes before the handover, unless the middleware has an action of its own, as a layout does: then only its name is on the path. Action ids are `act:<entry name>`; a name used in several places says which: the first folder that tells them apart, as in `/login (admin)` and `/login (web)`, else the file. What still repeats gets `~2`, `~3`.
- **Step order** = depth-first from the entry, children by call-site position (line, then column). An awaited call, or a call to a synchronous function, runs to completion before the next sibling. A call to an async function nobody awaits only starts there: its own calls come after the caller's remaining siblings, because the caller doesn't wait for them. A `then` handler sorts after the call that produces the promise. Each edge appears once, each node is expanded once, so cycles end.
- **Views** split long paths. A plugin names the functions a reader takes for a part of their own (`boundaries`: for React, components and hooks), and the engine picks by size: a boundary is a view when it still has at least 25 steps once its own views are taken out, so a wrapper around three big sheets is not one. Paths of up to 40 steps stay whole. Both numbers are options (`views` in the config, `false` for none). On a React app of 7,600 functions the median page went from 295 steps to 73, and between versions weeks apart about one view in twenty came or went.
- **Depth** is the shortest distance from the entry, so the depth limit (default 12) cuts the same nodes however the walk reaches them. A step's `depth` is its source's depth + 1.
- **Slice cut-offs**: `external` and `dynamic` nodes are leaves (kept in the slice, never expanded); utility nodes are left out entirely, with whatever only they reach; the entry is never hidden.
- **Noise.** A node gets the `utility` tag when its id contains an ignore-list word (`logger`, `logging`, `console`, `assert`, `debug`; matched as whole words after splitting on punctuation and camelCase, so `debugger` is not `debug`), or when it is a small shared leaf: used by at least 3 actions and 60% of all of them, at most 2 distinct callees, at most 20 lines. Externals and entries are never tagged, and middleware only for its name: being shared is its job. A middleware tagged that way (`requestLogger`) is left out of the paths. Shares are measured on full slices, so a helper cannot hide itself by being cut off. All thresholds are options.
- **Feature** = group of actions. Precedence: config rules (name patterns on the action name or entry file, `*` as wildcard, first match wins) → route prefix → directory. The route prefix is the first path segment that isn't `api`, a version (`v2`) or a parameter, so `/api/users/:id` and `/:locale/users` belong to `users`. An action without an address in the same file as one that has it, such as a click on a page, goes with the page. The directory key is the folder inside one made to hold features (`features/queueManagement`, `modules/users`, `domains/…`), wherever that is, so a feature two apps share is one feature. Without it, it is the first folder that tells the entry's file apart from the other entries' (shared leading folders, generic ones such as `src` and `routes`, and ones that stand for a parameter, `[locale]`, are skipped), else the file name. A feature reached by several rules keeps the strongest source. Leiden community detection, the planned last fallback, is not built: the directory rule always produces a group, so nothing would reach it. `community` and `ai` stay in the schema for later.
- **Coverage** (`coverage`) counts the project's own functions, without utilities, how many are on some action's path, and the `dynamic` edges. It also counts the functions that only uncalled exports lead to (`onlyFromUncalled`), since a call the scan missed turns its function into an action and would otherwise raise the share, and those a path stops right before at the depth limit (`cut`). `clario scan` prints it, so a map with gaps doesn't pass for a whole one. It isn't stored in the document.
- Features get a name from their key (`user-profiles` → "User profiles"). AI-written summaries are phase 3 and go in the optional `summary` field.

### 4.6 Blast radius
Implemented in `@clario/core` (`impact`). A changed span is a file plus an inclusive line range (the whole file when no range is given). It touches every node of that file whose span overlaps the range, except an enclosing function when the range lies wholly inside a nested one. The affected set is those nodes plus everything that can reach them over the edges slices follow. An action is hit when its slice holds an affected node, which also catches a change in a hidden utility through the callers that stay in the slice; features come from the hit actions. When a change sits inside a view, `viewTrail` gives the views on the way to it, and the CLI prints `/orders in OrderTable > RefundDialog` (`within` in the JSON). Changed nodes that no action reaches are returned as `unmapped`, and the CLI names them instead of printing a bare "none", because a scan can miss a call. Edits outside every function (a top-level `const`, `let`, class or enum) are not nodes, so the CLI parses the changed file, finds the top-level declarations the lines touch (and the ones built from them), and passes the functions whose code mentions one of those names as extra changed nodes, in the same file and in files that import the name from it. The result lists them as `topLevel`; a change no function reads is reported as such, not as "no actions". Changed configuration files (`.json`, `.jsonc`, `.yml`, `.yaml`, `.toml`, `.ini`, `.env*`) that the map doesn't cover are listed as `config`, since they can change behaviour with no code diff; docs and other files are not. `clario impact --base origin/main` (M7) maps git diff hunks to changed spans first, so a CI job can comment "this PR touches 3 features: Auth, Checkout, Webhooks". The project's git config is untrusted input, so every git call runs with the config keys that start programs switched off (fsmonitor, hooks, pager, filter and diff drivers, credential helpers, askpass, ssh command), submodules ignored and fetching disabled. `--markdown` renders the result as a pull request comment that starts with a hidden `<!-- clario-impact -->` marker, so a job can find its own comment and edit it.

**Before and after.** Code that is gone is in no map of the project as it is now: a route taken out, a middleware no longer in front of one, a deleted file. So `impact` also works out the map of the base (`compareWithBase` in `packages/cli/src/run.ts`): the same scan, with the text of changed and deleted files as git has it (`textOf` in `ProjectInput`), and nothing checked out. `packages/cli/src/before.ts` then compares the two. An action is the same one when it answers the same address, a method and path or a command, and else when it has the same entry or name. One that is new or runs through other functions (`chainOf`) is hit. One that is gone is listed in `removed`, unless it only stopped being an export nobody calls or a file nobody imports. Lines that were only taken out, and deleted files, are looked up in the old map, and the actions that ran them are followed into the new one; their functions are in `gone`. The second scan makes `impact` take about twice as long as `scan`. It is skipped when no code file of the base changed.

**What a file sets up.** `app.use(cors())` runs code of a package and `app.set('trust proxy', 1)` runs none, so no path shows them. `packages/cli/src/setup.ts` compares the calls at the top of a changed file with those at the base (`setup` of the adapter, which leaves out layout, comments and the bodies of inline functions). When they differ and the paths do not tell, or a call is given something from a package, the result has `setup`: the file, and the actions it sets up, to check. A chain kept in a variable (`new Hono().get(…)`) counts only in a file that sets up actions, since schemas and queries are written the same way.

**Imports of a deleted file.** `packages/cli/src/deleted.ts` names the files whose import of one now leads nowhere (`stillImported`).

**Uncalled exports.** An exported function nobody is seen calling is an action, so a missed call ends the trail there. The hit actions of that sort are listed as `uncalled`, with a line that says to check who uses them.

**Copies left behind.** Code that was copied gets fixed in one place and forgotten in the other. `packages/cli/src/copies.ts` reports a function (`copies` in the JSON) when a changed file held its exact text at the base and no longer does, while that file still has a function of the same name. Lines are compared without indentation, functions under six lines are left out, since many are the same by chance, and of nested copies only the outer one is named. A copy removed for a shared function is not reported, and neither is one that changed too. The old text comes from `git cat-file`, only for files that share a function name with another.

### 4.7 Data shown on edges
The map records, per call edge, the **argument expressions** (truncated) and maps them to the callee's **parameter names**. That covers "what data moves where" for the viewer. Full data-flow and taint analysis are out of scope on purpose: they are a research problem of their own.

---

## 5. Tech stack

### 5.1 Analysis engine — decision

| Option | Syntax | Semantics (symbols, types, cross-file) | Module resolution | Multi-language | Verdict |
|---|---|---|---|---|---|
| **TypeScript Compiler API** (`typescript`) | ✔ JS + TS | ✔ checker resolves calls, methods, aliases, re-exports; works on JS with `allowJs` | ✔ built in, reads tsconfig/jsconfig `paths` | ✘ | **Use for the JS/TS adapter.** TS support comes almost free. |
| ts-morph | ✔ | ✔ (wraps the above) | ✔ | ✘ | Nicer API, but extra memory and abstraction over the same engine. Not worth it for a hot path. |
| @babel/parser | ✔ | ✘ (you build scopes, resolution, re-exports yourself) | ✘ | ✘ | Months of reinventing what TS already does. |
| oxc-parser | ✔ very fast | ✘ (semantic crate exists, cross-file resolution does not) | via `oxc-resolver` | ✘ | Good future swap for a fast syntactic pre-pass; not enough alone. |
| Tree-sitter | ✔ error-tolerant, incremental | ✘ | ✘ | ✔ 100+ grammars | Great for syntax, weak for call resolution. Use only as a heuristic fallback adapter. |
| **SCIP indexes** (scip-python, scip-go, scip-dotnet, scip-java) | — | ✔ precise defs/refs produced by each language's real compiler | ✔ | ✔ | **Use for Python/Go/C# in phase 3.** One `lang-scip` adapter covers many languages with compiler-grade accuracy. |

**Recommendation:** TypeScript Compiler API now (JS + TS), SCIP for other languages later, Tree-sitter only as a last-resort heuristic adapter.

**Version note (checked 2026-12-08):** `typescript@7` (native Go compiler) is the npm `latest` and the repo uses it for type-checking, but its programmatic API is still published only under `typescript/unstable/*`. `@clario/lang-js` therefore depends on `typescript@6` (the last JS-based release, stable Compiler API) as a regular dependency. The adapter boundary keeps the later move to the TS 7 API a contained change once it is stable.

One `ts.Program` covers the whole project, with the `paths` of each app's own tsconfig. A monorepo of 110,000 lines scans in about 15 seconds on a laptop, and one of 154,000 in just under 30. If that stops being enough, the next steps are a cache per file by content hash and worker threads.

### 5.2 Graph rendering — decision

The viewer draws the graph itself: cards are HTML, arrows are one SVG layer, and ELK works out the places in a Web Worker. A path on screen has tens of cards, a few hundred at most, so plain DOM is fast enough, and cards, arrows, badges and the moving dot are styled like the rest of the app.

| Option | Verdict |
|---|---|
| **Own cards and SVG arrows** | **Used.** Full control over arrows that merge, split into views and light up in order, with no library to work around. |
| **ELK.js** | **Used** for layout, off the main thread: layers, orthogonal arrows. |
| React Flow | Considered first. Its nodes, handles and viewport would each have been replaced. |
| Dagre | No longer maintained, and has no orthogonal arrows. |
| Sigma.js, WebGL | For tens of thousands of nodes. Only a map of a whole project would need it. |

**Key UX rule:** never draw every function at once. The sidebar shows features, picking an action draws its path only, long paths start folded, and big parts are views. This removes the performance problem instead of fighting it.

### 5.3 Full stack

| Area | Choice | Why |
|---|---|---|
| Runtime | Node 22+, ESM only | native fetch, no CJS dual-build overhead |
| Language | TypeScript strict, `exactOptionalPropertyTypes` | contract-heavy project |
| Monorepo | pnpm workspaces + Turborepo | fast, cached task graph |
| Build (libs) | tsdown | ESM + d.ts, fast |
| Lint/format | Biome | one tool, fast |
| Tests | Vitest (unit, integration), Vitest browser mode (components), Playwright (viewer e2e), fast-check (properties) | see execution plan |
| Schema | TypeBox, one definition for the types, the validator and the emitted JSON Schema (2020-12), cross-checked with Ajv in tests | no codegen, and a contract other languages can use |
| CLI | citty | small, typed |
| Config | `clario.config.json`, plain JSON | nothing of the analyzed project is executed |
| Local server | Hono on `@hono/node-server` | tiny; serves viewer assets, `.cgraph`, and source snippets on demand |
| Viewer | Vite, React 19, Zustand, Tailwind v4, ELK, Shiki for code | few dependencies; read-only code highlighting without Monaco's weight |
| Releases | Changesets + GitHub Actions, npm provenance | per-package semver and changelogs |
| Commits | Conventional Commits + commitlint | clean history, readable release notes |

---

## 6. Viewer architecture

```
viewer/src/
├─ data/        indexes over the map, the steps of a path, folding, views, search
├─ canvas/      layout (ELK), cards, arrows, viewport, the switches on the map
├─ inspector/   what the side panel says about a function, and its code
├─ shell/       sidebar, canvas, inspector, timeline, top bar, status panels
├─ playback/    speed of Play
├─ state/       Zustand store, shortcuts, panel widths, theme; synced to the URL
├─ host/        access to the host bridge
└─ brand/       the mark
```

**Middleware** is drawn from the left, each handing over to the next, with the entry after the last one. It stays visible when folded. `Step 0` is the first middleware.

**Views.** A view on a path is one card with a way in (`Open 328`), and the breadcrumb leads back out, to the step that went in. The switch on the canvas shows a path split into its views or combined, with all of them in place; the step stays on the same call. Views are listed under the page that is open, down to the one shown. Those most pages lead into, such as a dialog or a loading screen, come last under one line, `2 shared views` (`sharedViews`: on at least five of the actions that lead into views, and on a quarter of them). The address keeps the way in (`?a=view:RefundDialog&in=act:/orders&in=view:OrderTable`) and the mode (`&v=combined`). A link without `in` takes the shortest way there.

**Long paths are folded.** A path of up to 40 steps is drawn whole. A longer one opens level by level while the next level still fits in 40, and each card shows how many functions it calls (`+12`) and opens or folds in place. A function on such a path that calls more than 12 others shows the 10 with the most calls behind them, in the order they run, and a button for the rest (`39 more`); a view counts with all it holds, and the last level brings them in. The timeline walks the steps that are drawn, and turns from ticks into a slider past 40. `?s=` counts steps on the whole path, so a link means the same step however the path is folded, and opening one unfolds what hides it. The view moves to the current function only when it is out of sight or too small to read, and a long path opens at its start, at a size that can be read.

**Layout** gives ELK the column and the order of every card, so it is told not to look for better ones (`thoroughness` 1, longest-path layering). On a real page of about 100 cards that is a fifth of the time for much the same drawing.

**Waiting.** Whatever takes long enough to notice shows a bar (`shell/progress-bar.tsx`): the map being read, checked or replaced by a newer one, a path being laid out, code being loaded. It has a percentage only where one is known, which is how much of the map has arrived. ELK does not say how far it is, so there the bar just keeps moving. It appears after 300 ms.

**Staleness.** On opening, on coming back to the tab and every 10 seconds while it is visible, the viewer asks the host how the map compares with the code (`mapStatus`). It lists edited, new and deleted files in the top bar, and marks code from an edited file. When the map file itself is newer, the viewer loads it and stays on the same action and step; a map that is still being written is tried again later.

**Search** covers actions and the project's own functions, by name, class or file. Picking a function opens the current action if it runs it, else the one with the shortest path that does, at the step that reaches it. A function no action runs is shown in the inspector alone, with a note saying so.

**Side panels** resize by dragging their edge or with the arrow keys, and a double click resets them. Widths are kept per browser, between 240px and half the window, and always leave the map 320px.

`HostBridge` is all the viewer needs from whatever shows it:

```ts
export interface HostBridge {
  loadGraph(onProgress?: (share: number) => void): Promise<unknown>;  // the raw map, telling how much has arrived
  readSource(ref: SourceRef, options?: ReadSourceOptions): Promise<SourceSnippet>;
  openInEditor(ref: SourceRef): Promise<void>;
  mapStatus(): Promise<MapStatus>;  // which files changed since the scan, and the map's version
}
```

The browser build talks to the CLI's Hono server over HTTP. An editor extension would implement the same calls with `postMessage` and show the same React bundle.

---

## 7. CLI surface

```
clario scan [dir]            write .cgraph (default <dir>/project.cgraph)
clario view [file]           start local server, open viewer
clario context [name]        digest of a feature, action, view or function for an AI agent (--whole)
clario query callers <id>    who calls a function; `callees` for what it calls (--json)
clario impact --base <ref>   features and actions touched by a git diff (--json, --markdown)
clario validate <file>       check a .cgraph file against the schema
```

Help is built in `packages/cli/src/help.ts` on top of citty's usage: `clario -h`, `clario <command> -h` and `clario help [command]` print the same text, with a description, examples, notes and the docs URL per command; `-v`/`--version` prints the version. Short options: `-o` (`scan --out`, `view --open`), `-p` (port), `-b` (base), `-j` (json), `-m` (markdown), `-f` (file), `-w` (`context --whole`). `clario --update` runs `npm install -g clario@latest` through an injected `Io.update` (so tests never touch npm), passes npm's output through and exits 0 on success, 1 otherwise, printing the command so the user can run it; it does not combine with other arguments. Exit codes: 0 ok, 1 the command failed (invalid file, unknown function, git problem, failed update), 2 usage mistake. citty drops options it does not know, so `packages/cli/src/options.ts` refuses them first, and options written before the command. Configuration is `clario.config.json` in the project root: plain data, so a scan never executes code. `clario` bundles the `@clario/*` packages and ships the built viewer in `dist/viewer`; `typescript`, `citty`, `hono` and `@hono/node-server` stay external dependencies.

`scan` and `impact` draw a progress bar on stderr once they have run for half a second (`packages/cli/src/progress.ts`): reading the code, following the calls, working out the paths. The analysis never yields, so the bar moves when the adapter reports (`onProgress`), not on a timer. It is wiped before anything else is printed, and it is not drawn when stderr is not a terminal, in CI, with `TERM=dumb` or with `--json`. Ctrl+C ends them at once: only `view` holds the signal, to close its server first, since a command that never yields could not answer it.

`clario view` rules, each covered by tests in `packages/cli/tests/view`:

- It binds `127.0.0.1` only, and rejects any request whose `Host` is not `127.0.0.1`, `localhost` or `[::1]` (DNS rebinding) and any non-GET request from another `Origin`.
- `/api/source` and `/api/open` take a path relative to the folder holding the `.cgraph`. They refuse `..`, absolute and drive paths, UNC paths, null bytes, percent escapes (`%2e%2e`, also double encoded) and links that lead outside the folder: the real path is resolved first, then checked. Refusals answer 400; a missing file answers 404.
- `/api/status` compares the content hashes in the map with the files on disk and lists new files a scan would read. It answers names only, never content, and follows no path out of the folder. When none of the map's files are there, the map was written away from its project, and it reports no change. Files are read again only when their size or time changes.
- `/api/open` accepts JSON only, refuses a body over 4 KB with 413 (counting bytes as they arrive, so a request that does not declare its length is cut off too), passes the real path to the editor as one argument with `shell: false` (on Windows it finds `Code.exe` behind `code.cmd`, since only a shell can start a `.cmd`), and never reports the editor's error text to the browser.
- The server reads the map on every request, so `clario scan` in another terminal shows up in the open page. Nothing in it runs the analyzed code.

Agents should call `clario context` / `clario query` rather than read a whole `.cgraph` file. On a large repo the full file will exceed any sensible token budget; targeted queries keep context small. On eight real projects half of the actions took under 250 tokens and nine in ten under 1,400, by the rule of four characters to a token. A feature holds all of its actions: half took under 1,000, the biggest 26,000.

---

## 8. File extensions

| Extension | Content | Status |
|---|---|---|
| `.cgraph` | static architecture map, JSON | in use |
| `.cgraph.zst` | compressed map (standard zstd, no custom format) | when needed |
| `.ctrace` | runtime execution trace, NDJSON events referencing `.cgraph` node IDs | an idea, not built |

A dedicated extension for "compressed" is unnecessary: standard compression on the same format keeps tooling simple. The runtime trace is a different data shape (an event stream), so it gets its own extension.
