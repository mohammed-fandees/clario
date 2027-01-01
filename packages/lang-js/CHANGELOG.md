# @clario/lang-js

## 0.13.5

### Patch Changes

- d507103: `clario impact` compares the paths with those at the base. It names routes, pages and commands that are gone, lists exactly the actions a middleware was added to or taken from, and maps deleted files and functions to what ran them. It takes about twice as long as before. In a fresh clone whose `tsconfig.json` extends one a tool writes, such as `.wxt/tsconfig.json`, the aliases are worked out from the files, with a warning, and `clario scan` says how many imports lead to no file.
- Updated dependencies [d507103]
  - @clario/core@0.13.4

## 0.13.4

### Patch Changes

- 14582fb: Calls that were missing without a mark are in the map: both sides of `ready ? save : skip`, the function in `make(1)(2)`, a named function kept by a package such as `debounce(save)`, getters and setters, and methods that a subclass replaces. Components drawn under another name or through a wrapper are linked, and one picked by a key or out of a list is marked `unknown`.

## 0.13.3

### Patch Changes

- 1233124: Entry points that were missing from the map are found: routes on `require('express').Router()`, in a `for…of` loop or behind a spread list of middleware, Hono's `openapi` and `createHandlers`, Next.js route methods defined in another file and components loaded with `next/dynamic`, React Router routes that load a whole file, and commands of a command, which now go by both names, `db push`. A function between the tags of a component is on the path like one in a prop.
- Updated dependencies [1233124]
  - @clario/core@0.13.3

## 0.13.2

### Patch Changes

- ac9e276: Calls on what a `Map`, a list, a promise, a React ref, state or a context holds lead to their function, and so do calls on a file loaded with `await import()`, `fn.call`, `fn.apply`, `fn.bind` and template tags of the project. Checked against TypeScript on 9 real projects, missed direct calls and renders went from 309 to 31.

## 0.13.1

### Patch Changes

- de0587d: Clario says where its answers end. `clario impact` names the actions to check when the calls that set up routes or middleware changed, names the files that still import a deleted one instead of saying no actions are affected, and says which functions count as actions only because no call to them was found. `clario query callers` no longer says flatly that nothing calls a function. `clario scan` says how many functions are reached only from such exports and when paths stop at the depth limit. An unknown option is refused with exit code 2; it used to be ignored.
- Updated dependencies [de0587d]
  - @clario/core@0.13.2

## 0.13.0

### Minor Changes

- 24994f7: Calls to functions that come out of a hook, a context or a store are followed: `const { can } = useRole()`, `useAuth().logout()`, `useStore((s) => s.show)`. In one app built on stores, 102 of 105 such calls lead to their function, up from 8.

## 0.12.0

### Minor Changes

- f141fd8: Calls to functions a package wraps are followed: `<Button />` on `const Button = forwardRef(…)` and `getUser(1)` on `const getUser = cache(…)`, from any file. In one app that is 559 links between its own functions that were missing. A function given as a prop says which prop runs it: `run by onClick`.

### Patch Changes

- Updated dependencies [f141fd8]
  - @clario/schema@0.8.0
  - @clario/core@0.13.1

## 0.11.2

### Patch Changes

- Updated dependencies [fc15e63]
  - @clario/core@0.13.0

## 0.11.1

### Patch Changes

- Updated dependencies [146e1e2]
  - @clario/core@0.12.0

## 0.11.0

### Minor Changes

- b6c9ea0: React Query mutations run where they are started. A click that calls `save.mutate()` leads to the request and on to `onSuccess`, and a page no longer looks as if it saved something by being opened. Functions in the options of a call go by the variable it is kept in: `remove.mutationFn`. Calls at the same place on a path are in the order they run.

### Patch Changes

- Updated dependencies [b6c9ea0]
  - @clario/core@0.11.0
  - @clario/schema@0.7.0

## 0.10.0

### Minor Changes

- 5b1fb96: A function given to a wrapper goes by the name of the result: `const requireUser = createMiddleware(async …)` is `requireUser`, no longer `createMiddleware()$0`. The same for `useCallback`, `memo`, `forwardRef`, `debounce` and wrappers of your own, so paths, `clario context` and the names of actions say what a function is for.
  
  The name of an action no longer repeats itself: `ChangePassword · submit: handleSubmit` is `ChangePassword · submit`.

## 0.9.0

### Minor Changes

- 9a2cf3d: No project comes out empty because its framework is not known yet. A file that does something when it is loaded and that nothing imports, such as a browser's `main.ts`, a worker, a serverless function or a seed script, gets an action of its own. Actions named after files that share a name say the whole path when the folder does not tell them apart.

### Patch Changes

- Updated dependencies [9a2cf3d]
  - @clario/core@0.10.0

## 0.8.0

### Minor Changes

- b270ec1: Slow work shows a progress bar. In the terminal, `clario scan` and `clario impact` say how far they are; nothing is drawn in CI, in a pipe or with `--json`. In the viewer, so do reading the map, laying out a path, loading code and taking in a new scan.

### Patch Changes

- Updated dependencies [b270ec1]
  - @clario/core@0.9.0

## 0.7.1

### Patch Changes

- ce83eca: Aliases are also found when the root `tsconfig.json` only refers to the config that has them, as Vite projects do.
- Updated dependencies [ce83eca]
- Updated dependencies [f5bb74f]
  - @clario/core@0.8.0
  - @clario/schema@0.6.0

## 0.7.0

### Minor Changes

- 5c6262b: Aliases are read from the `tsconfig.json` or `jsconfig.json` nearest to each file, so a monorepo scanned from its root follows `@/…` in every app. Aliases in `clario.config.json` now link calls too, not only imports. A function called where it is written, `(() => { … })()`, and what `useEffect` returns to clean up are on the path.

### Patch Changes

- Updated dependencies [5c6262b]
  - @clario/core@0.7.1

## 0.6.0

### Minor Changes

- 8c24c19: Markup is read: which component renders which, with its props, and the functions given as props (`onSave={save}`), which belong to the component that wrote them. Calls such as `onSave()` inside a shared component no longer count as unknown when some element gives them. The format is 1.4, with a new `renders` edge kind.
- 14cf07a: With React Router, every page is an action named by its path, from route objects and `<Route>` elements, behind the layouts and guards around it. A layout is an action of its own. Scans are also faster: a package is looked up on disk once per folder, which halves the time of a big project.
- 14cf07a: React apps are read: where they are mounted, components behind `memo`, `forwardRef` and `lazy`, functions kept by `useCallback`, and each event that does something as an action, such as `BookingForm · submit: createBooking`.

### Patch Changes

- e271460: Everything the CLI knew about JavaScript projects (which folders to skip, the manifest, the entry module, reading top-level declarations) now comes from the JavaScript adapter, so another language can bring its own. Maps and output stay the same.
- 5ae334c: The JavaScript linker is split by what each part answers: what a name stands for, what a call is given, and who runs what. Nothing in the maps changes.
- Updated dependencies [8c24c19]
- Updated dependencies [e271460]
- Updated dependencies [14cf07a]
- Updated dependencies [14cf07a]
  - @clario/core@0.7.0
  - @clario/schema@0.5.0

## 0.5.2

### Patch Changes

- 0d1ce7e: An app inside a monorepo is read when you scan from the root: Express and Commander are recognised by what the code imports, not by the root `package.json`. Before, such a scan found no routes and no commands. Listeners registered in a loop over a literal list are now linked to their events. Inside, everything Clario knows about a library is one plugin, which can now add links between functions as well as entry points.
- Updated dependencies [0d1ce7e]
  - @clario/core@0.6.0

## 0.5.1

### Patch Changes

- 7aea020: A package whose types are installed separately goes by its own name: `@types/express` is `express`. Before, a TypeScript project with `@types/express` installed got no Express routes at all.
- Updated dependencies [d084872]
  - @clario/core@0.5.1
  - @clario/schema@0.4.1

## 0.5.0

### Minor Changes

- 5a8bdd5: Express is read the way projects write it. Routes are found when the router comes from `require` used in place, a class, a function that returns it or a parameter, when handlers are wrapped (`asyncHandler(fn)`), bound or in a list, when `route()` calls are chained, and when paths are built from constants. A router mounted without a path keeps the prefix above it. The middleware a request passes through is now on its path, so `clario impact` on a guard lists the routes behind it. Error handlers and catch-all handlers get actions of their own. The format is 1.3, with a new `next` edge kind.

### Patch Changes

- Updated dependencies [5a8bdd5]
  - @clario/core@0.5.0
  - @clario/schema@0.4.0

## 0.4.0

### Minor Changes

- bae9d84: Paths now go inside callbacks: a function given to `map`, `setTimeout`, `new Promise`, a database transaction or an options object is followed as `likely` or `guess`. Calls through an interface reach the classes that implement it, and calls on an object a package made (`prisma.user.findMany()`) show up as package calls. Calls that can't be followed are recorded by name. `clario scan` prints how many of your functions the paths reach, and `clario impact` names changed functions no known path runs (`unmapped` in `--json`) instead of only saying "none".

### Patch Changes

- Updated dependencies [bae9d84]
  - @clario/core@0.4.0

## 0.3.3

### Patch Changes

- f48a126: Functions a CommonJS file exports through `module.exports` or `exports.x` are now exported nodes, so a library written that way gets an action for each of them.
- 000753c: Routes registered in a loop over a literal list, such as `routes.forEach(([method, path, handler]) => app[method](path, handler))`, now become actions: calls inside a `forEach` callback are read once per row.
- fc5ef8b: A scan no longer rebuilds the graph for every action: it is indexed once, edge ids are found with a map, and each file is read from disk once by the analyzer. A scan with thousands of actions is linear instead of quadratic.
- 28ecd70: A file that starts with a shebang or checks whether it is the main module (`require.main === module`, `import.meta.main`) now gets an action named after the file, so scripts without a `bin` entry are mapped.
- 0dfb9ff: A scan and `impact` now warn on stderr about a file with a syntax error, naming the file and the first error, and keep scanning.
- Updated dependencies [0e0fa3a]
- Updated dependencies [fc5ef8b]
- Updated dependencies [28ecd70]
- Updated dependencies [47f645f]
- Updated dependencies [0dfb9ff]
  - @clario/core@0.3.3
  - @clario/schema@0.3.1

## 0.3.2

### Patch Changes

- 82cecae: A file that is nested too deeply (generated code, a very long operator chain) is now skipped with a message naming it, instead of stopping the whole scan.
- Updated dependencies [82cecae]
- Updated dependencies [bb6cf6c]
  - @clario/core@0.3.1
  - @clario/schema@0.3.0

## 0.3.1

### Patch Changes

- Updated dependencies [8305153]
  - @clario/schema@0.2.0
  - @clario/core@0.3.0

## 0.3.0

### Minor Changes

- ad95b05: Adapters now return `calls`: every call site as a language-neutral fact (callee, resolved target, receiver and arguments as values, call chains). Core adds the `EntryDetector` contract and the `CallSite`/`ValueRef` types detectors read.

### Patch Changes

- Updated dependencies [ad95b05]
- Updated dependencies [990a73b]
  - @clario/core@0.2.0

## 0.2.0

### Minor Changes

- 46c6ca5: Link calls across a project with `analyzeProject` (also exposed as `jsAdapter`). Direct calls, methods on typed receivers, constructors, package calls, callbacks (`passes`/`invokes`), promise chains, events and computed calls become edges, each with its call site, awaited flag, arguments mapped to parameters, and a confidence level.

### Patch Changes

- Updated dependencies [46c6ca5]
  - @clario/core@0.1.0

## 0.1.0

### Minor Changes

- e764500: Add `extractModule`, which finds every function-like declaration in a JavaScript or TypeScript file (functions, arrows, class members, object methods, callbacks, IIFEs) and returns schema-valid `.cgraph` nodes with stable ids, spans, params and flags.
- a651586: Resolve imports and exports across a project with `resolveModules`. ES modules, CommonJS `require`, dynamic `import()`, re-exports, `tsconfig`/`jsconfig` `paths` and bundler aliases all map to project files, `pkg:<name>` or `unresolved:<specifier>`. Type-only imports and exports are left out.

### Patch Changes

- Updated dependencies [0907f79]
  - @clario/schema@0.1.0
