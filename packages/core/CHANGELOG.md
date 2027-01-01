# @clario/core

## 0.13.4

### Patch Changes

- d507103: `clario impact` compares the paths with those at the base. It names routes, pages and commands that are gone, lists exactly the actions a middleware was added to or taken from, and maps deleted files and functions to what ran them. It takes about twice as long as before. In a fresh clone whose `tsconfig.json` extends one a tool writes, such as `.wxt/tsconfig.json`, the aliases are worked out from the files, with a warning, and `clario scan` says how many imports lead to no file.

## 0.13.3

### Patch Changes

- 1233124: Entry points that were missing from the map are found: routes on `require('express').Router()`, in a `for…of` loop or behind a spread list of middleware, Hono's `openapi` and `createHandlers`, Next.js route methods defined in another file and components loaded with `next/dynamic`, React Router routes that load a whole file, and commands of a command, which now go by both names, `db push`. A function between the tags of a component is on the path like one in a prop.

## 0.13.2

### Patch Changes

- de0587d: Clario says where its answers end. `clario impact` names the actions to check when the calls that set up routes or middleware changed, names the files that still import a deleted one instead of saying no actions are affected, and says which functions count as actions only because no call to them was found. `clario query callers` no longer says flatly that nothing calls a function. `clario scan` says how many functions are reached only from such exports and when paths stop at the depth limit. An unknown option is refused with exit code 2; it used to be ignored.

## 0.13.1

### Patch Changes

- Updated dependencies [f141fd8]
  - @clario/schema@0.8.0

## 0.13.0

### Minor Changes

- fc15e63: Features are named after what they are about, not after the app they are in. The folder inside `features/`, `modules/` or `domains/` names the feature, and what is clicked in a page file goes with the page. In a monorepo, one feature called Business with 249 actions became Queue management, Prescriptions, Patients and others.

## 0.12.0

### Minor Changes

- 146e1e2: Next.js apps are read: every page is an action with its address, `/dashboard/bookings/:id`, behind its layouts, and so is every method of a route file, `POST /api/bookings`. Error, not-found and loading files, layouts and the middleware are there too, and the `pages` folder with `_app` and `getServerSideProps`. Actions are grouped by the first part of their address that is no parameter, so `/:locale/admin` is under Admin.

## 0.11.0

### Minor Changes

- b6c9ea0: React Query mutations run where they are started. A click that calls `save.mutate()` leads to the request and on to `onSuccess`, and a page no longer looks as if it saved something by being opened. Functions in the options of a call go by the variable it is kept in: `remove.mutationFn`. Calls at the same place on a path are in the order they run.

### Patch Changes

- Updated dependencies [b6c9ea0]
  - @clario/schema@0.7.0

## 0.10.0

### Minor Changes

- 9a2cf3d: No project comes out empty because its framework is not known yet. A file that does something when it is loaded and that nothing imports, such as a browser's `main.ts`, a worker, a serverless function or a seed script, gets an action of its own. Actions named after files that share a name say the whole path when the folder does not tell them apart.

## 0.9.0

### Minor Changes

- b270ec1: Slow work shows a progress bar. In the terminal, `clario scan` and `clario impact` say how far they are; nothing is drawn in CI, in a pipe or with `--json`. In the viewer, so do reading the map, laying out a path, loading code and taking in a new scan.

## 0.8.0

### Minor Changes

- ce83eca: Fewer repeated actions. Handlers of one component that do the same thing on the same event are one action, and still found by `clario impact` whichever of them changes. Actions of different apps that share a name say where they are from: `/login (admin)`, `/login (web)`. `clario context /login` lists them to pick from. The list says how many there are (`×11`), and the inspector and `clario context` name them.
- f5bb74f: Long paths are split into views, one per big component or hook, each told once. `clario context` prints a page with its views named, one view by its id (`view:WalkInSheet`), or everything in place with `--whole`. `clario impact` says where in a page a change is: `/dashboard in QueueTodayPanel > WalkInSheet`. Set `views` in `clario.config.json` to change the sizes, or to `false` for whole paths. The format is 1.5.

### Patch Changes

- Updated dependencies [ce83eca]
- Updated dependencies [f5bb74f]
  - @clario/schema@0.6.0

## 0.7.1

### Patch Changes

- 5c6262b: Aliases are read from the `tsconfig.json` or `jsconfig.json` nearest to each file, so a monorepo scanned from its root follows `@/…` in every app. Aliases in `clario.config.json` now link calls too, not only imports. A function called where it is written, `(() => { … })()`, and what `useEffect` returns to clean up are on the path.

## 0.7.0

### Minor Changes

- 8c24c19: Markup is read: which component renders which, with its props, and the functions given as props (`onSave={save}`), which belong to the component that wrote them. Calls such as `onSave()` inside a shared component no longer count as unknown when some element gives them. The format is 1.4, with a new `renders` edge kind.
- 14cf07a: With React Router, every page is an action named by its path, from route objects and `<Route>` elements, behind the layouts and guards around it. A layout is an action of its own. Scans are also faster: a package is looked up on disk once per folder, which halves the time of a big project.
- 14cf07a: React apps are read: where they are mounted, components behind `memo`, `forwardRef` and `lazy`, functions kept by `useCallback`, and each event that does something as an action, such as `BookingForm · submit: createBooking`.

### Patch Changes

- e271460: Everything the CLI knew about JavaScript projects (which folders to skip, the manifest, the entry module, reading top-level declarations) now comes from the JavaScript adapter, so another language can bring its own. Maps and output stay the same.
- Updated dependencies [8c24c19]
  - @clario/schema@0.5.0

## 0.6.0

### Minor Changes

- 0d1ce7e: An app inside a monorepo is read when you scan from the root: Express and Commander are recognised by what the code imports, not by the root `package.json`. Before, such a scan found no routes and no commands. Listeners registered in a loop over a literal list are now linked to their events. Inside, everything Clario knows about a library is one plugin, which can now add links between functions as well as entry points.

## 0.5.1

### Patch Changes

- d084872: What each kind of edge means is described once, in `edgeBehavior` of `@clario/schema`, and the CLI, the engine and the viewer read it from there. Maps stay the same. A map from a newer Clario with an edge kind this version doesn't know now follows it only where a path lists it. `FOLLOWED_EDGE_KINDS` is gone from `@clario/core`.
- Updated dependencies [d084872]
  - @clario/schema@0.4.1

## 0.5.0

### Minor Changes

- 5a8bdd5: Express is read the way projects write it. Routes are found when the router comes from `require` used in place, a class, a function that returns it or a parameter, when handlers are wrapped (`asyncHandler(fn)`), bound or in a list, when `route()` calls are chained, and when paths are built from constants. A router mounted without a path keeps the prefix above it. The middleware a request passes through is now on its path, so `clario impact` on a guard lists the routes behind it. Error handlers and catch-all handlers get actions of their own. The format is 1.3, with a new `next` edge kind.

### Patch Changes

- Updated dependencies [5a8bdd5]
  - @clario/schema@0.4.0

## 0.4.0

### Minor Changes

- bae9d84: Paths now go inside callbacks: a function given to `map`, `setTimeout`, `new Promise`, a database transaction or an options object is followed as `likely` or `guess`. Calls through an interface reach the classes that implement it, and calls on an object a package made (`prisma.user.findMany()`) show up as package calls. Calls that can't be followed are recorded by name. `clario scan` prints how many of your functions the paths reach, and `clario impact` names changed functions no known path runs (`unmapped` in `--json`) instead of only saying "none".

## 0.3.3

### Patch Changes

- 0e0fa3a: `clario impact` now maps a changed top-level `const`, class or enum to the functions that read it, in the same file and in files that import it, instead of saying no function changed.
- fc5ef8b: A scan no longer rebuilds the graph for every action: it is indexed once, edge ids are found with a map, and each file is read from disk once by the analyzer. A scan with thousands of actions is linear instead of quadratic.
- 28ecd70: A file that starts with a shebang or checks whether it is the main module (`require.main === module`, `import.meta.main`) now gets an action named after the file, so scripts without a `bin` entry are mapped.
- 0dfb9ff: A scan and `impact` now warn on stderr about a file with a syntax error, naming the file and the first error, and keep scanning.
- Updated dependencies [47f645f]
  - @clario/schema@0.3.1

## 0.3.2

### Patch Changes

- 9ccf84b: A `*` in a feature rule of `clario.config.json` is matched in one pass, so a pattern with many stars can't hang the scan.

## 0.3.1

### Patch Changes

- 82cecae: A file that is nested too deeply (generated code, a very long operator chain) is now skipped with a message naming it, instead of stopping the whole scan.
- Updated dependencies [bb6cf6c]
  - @clario/schema@0.3.0

## 0.3.0

### Minor Changes

- 8305153: Features can carry an icon. Set `icon` on a feature rule in `clario.config.json`; the `.cgraph` format moves to 1.1.0 with an optional `feature.icon`.

### Patch Changes

- Updated dependencies [8305153]
  - @clario/schema@0.2.0

## 0.2.1

### Patch Changes

- dcf2eeb: Scans skip `test/`, `tests/`, `fixtures/` and `__mocks__` folders by default. In a monorepo, features are named after each package instead of `packages` or `apps`. `clario context` shows where same-named actions live and asks which one you mean instead of picking one.

## 0.2.0

### Minor Changes

- ad95b05: Adapters now return `calls`: every call site as a language-neutral fact (callee, resolved target, receiver and arguments as values, call chains). Core adds the `EntryDetector` contract and the `CallSite`/`ValueRef` types detectors read.
- 990a73b: Adds `derive`: turns a linked graph and detected entries into actions with ordered steps, `entry` and `utility` tags, and features (config rules, route prefix, directory). Also exports `sliceFrom`, `findUtilities`, `groupFeatures` and `impact` (changed file and lines to affected nodes, actions and features).

## 0.1.0

### Minor Changes

- 46c6ca5: First release of the core: the `LanguageAdapter` contract and `assembleGraph`, which merges adapter results, sorts them into file order, gives each edge a short content-hash id, and rejects dangling or duplicate entries with a `GraphError` listing every problem.
