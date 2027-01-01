# @clario/detectors

## 0.10.1

### Patch Changes

- 1233124: Entry points that were missing from the map are found: routes on `require('express').Router()`, in a `for…of` loop or behind a spread list of middleware, Hono's `openapi` and `createHandlers`, Next.js route methods defined in another file and components loaded with `next/dynamic`, React Router routes that load a whole file, and commands of a command, which now go by both names, `db push`. A function between the tags of a component is on the path like one in a prop.
- Updated dependencies [1233124]
  - @clario/core@0.13.3

## 0.10.0

### Minor Changes

- f141fd8: Calls to functions a package wraps are followed: `<Button />` on `const Button = forwardRef(…)` and `getUser(1)` on `const getUser = cache(…)`, from any file. In one app that is 559 links between its own functions that were missing. A function given as a prop says which prop runs it: `run by onClick`.

### Patch Changes

- Updated dependencies [f141fd8]
  - @clario/schema@0.8.0
  - @clario/core@0.13.1

## 0.9.1

### Patch Changes

- Updated dependencies [fc15e63]
  - @clario/core@0.13.0

## 0.9.0

### Minor Changes

- 146e1e2: Next.js apps are read: every page is an action with its address, `/dashboard/bookings/:id`, behind its layouts, and so is every method of a route file, `POST /api/bookings`. Error, not-found and loading files, layouts and the middleware are there too, and the `pages` folder with `_app` and `getServerSideProps`. Actions are grouped by the first part of their address that is no parameter, so `/:locale/admin` is under Admin.

### Patch Changes

- Updated dependencies [146e1e2]
  - @clario/core@0.12.0

## 0.8.0

### Minor Changes

- b6c9ea0: React Query mutations run where they are started. A click that calls `save.mutate()` leads to the request and on to `onSuccess`, and a page no longer looks as if it saved something by being opened. Functions in the options of a call go by the variable it is kept in: `remove.mutationFn`. Calls at the same place on a path are in the order they run.

### Patch Changes

- Updated dependencies [b6c9ea0]
  - @clario/core@0.11.0
  - @clario/schema@0.7.0

## 0.7.0

### Minor Changes

- 5e9d7cf: Hono apps are read: each route is an action, under the paths its app is mounted on, with the middleware a request goes through first. Chained calls, `route`, `basePath`, `on`, `onError` and `notFound` are known. Express routers whose routes are chained onto `Router()` are now found under the path they are mounted on.

## 0.6.0

### Minor Changes

- 9a2cf3d: No project comes out empty because its framework is not known yet. A file that does something when it is loaded and that nothing imports, such as a browser's `main.ts`, a worker, a serverless function or a seed script, gets an action of its own. Actions named after files that share a name say the whole path when the folder does not tell them apart.

### Patch Changes

- Updated dependencies [9a2cf3d]
  - @clario/core@0.10.0

## 0.5.1

### Patch Changes

- Updated dependencies [b270ec1]
  - @clario/core@0.9.0

## 0.5.0

### Minor Changes

- ce83eca: Fewer repeated actions. Handlers of one component that do the same thing on the same event are one action, and still found by `clario impact` whichever of them changes. Actions of different apps that share a name say where they are from: `/login (admin)`, `/login (web)`. `clario context /login` lists them to pick from. The list says how many there are (`×11`), and the inspector and `clario context` name them.
- f5bb74f: Long paths are split into views, one per big component or hook, each told once. `clario context` prints a page with its views named, one view by its id (`view:WalkInSheet`), or everything in place with `--whole`. `clario impact` says where in a page a change is: `/dashboard in QueueTodayPanel > WalkInSheet`. Set `views` in `clario.config.json` to change the sizes, or to `false` for whole paths. The format is 1.5.

### Patch Changes

- Updated dependencies [ce83eca]
- Updated dependencies [f5bb74f]
  - @clario/core@0.8.0
  - @clario/schema@0.6.0

## 0.4.1

### Patch Changes

- 5c6262b: Aliases are read from the `tsconfig.json` or `jsconfig.json` nearest to each file, so a monorepo scanned from its root follows `@/…` in every app. Aliases in `clario.config.json` now link calls too, not only imports. A function called where it is written, `(() => { … })()`, and what `useEffect` returns to clean up are on the path.
- Updated dependencies [5c6262b]
  - @clario/core@0.7.1

## 0.4.0

### Minor Changes

- 14cf07a: With React Router, every page is an action named by its path, from route objects and `<Route>` elements, behind the layouts and guards around it. A layout is an action of its own. Scans are also faster: a package is looked up on disk once per folder, which halves the time of a big project.
- 14cf07a: React apps are read: where they are mounted, components behind `memo`, `forwardRef` and `lazy`, functions kept by `useCallback`, and each event that does something as an action, such as `BookingForm · submit: createBooking`.

### Patch Changes

- Updated dependencies [8c24c19]
- Updated dependencies [e271460]
- Updated dependencies [14cf07a]
- Updated dependencies [14cf07a]
  - @clario/core@0.7.0
  - @clario/schema@0.5.0

## 0.3.0

### Minor Changes

- 0d1ce7e: An app inside a monorepo is read when you scan from the root: Express and Commander are recognised by what the code imports, not by the root `package.json`. Before, such a scan found no routes and no commands. Listeners registered in a loop over a literal list are now linked to their events. Inside, everything Clario knows about a library is one plugin, which can now add links between functions as well as entry points.

### Patch Changes

- Updated dependencies [0d1ce7e]
  - @clario/core@0.6.0

## 0.2.0

### Minor Changes

- 5a8bdd5: Express is read the way projects write it. Routes are found when the router comes from `require` used in place, a class, a function that returns it or a parameter, when handlers are wrapped (`asyncHandler(fn)`), bound or in a list, when `route()` calls are chained, and when paths are built from constants. A router mounted without a path keeps the prefix above it. The middleware a request passes through is now on its path, so `clario impact` on a guard lists the routes behind it. Error handlers and catch-all handlers get actions of their own. The format is 1.3, with a new `next` edge kind.

### Patch Changes

- Updated dependencies [5a8bdd5]
  - @clario/core@0.5.0
  - @clario/schema@0.4.0

## 0.1.4

### Patch Changes

- bae9d84: Paths now go inside callbacks: a function given to `map`, `setTimeout`, `new Promise`, a database transaction or an options object is followed as `likely` or `guess`. Calls through an interface reach the classes that implement it, and calls on an object a package made (`prisma.user.findMany()`) show up as package calls. Calls that can't be followed are recorded by name. `clario scan` prints how many of your functions the paths reach, and `clario impact` names changed functions no known path runs (`unmapped` in `--json`) instead of only saying "none".
- Updated dependencies [bae9d84]
  - @clario/core@0.4.0

## 0.1.3

### Patch Changes

- f8be18d: A `bin` file that only imports the file that starts the program now gets an action: the entry is the nearest imported file that runs code at its top level.
- f48a126: Functions a CommonJS file exports through `module.exports` or `exports.x` are now exported nodes, so a library written that way gets an action for each of them.
- 28ecd70: A file that starts with a shebang or checks whether it is the main module (`require.main === module`, `import.meta.main`) now gets an action named after the file, so scripts without a `bin` entry are mapped.
- Updated dependencies [0e0fa3a]
- Updated dependencies [fc5ef8b]
- Updated dependencies [28ecd70]
- Updated dependencies [47f645f]
- Updated dependencies [0dfb9ff]
  - @clario/core@0.3.3
  - @clario/schema@0.3.1

## 0.1.2

### Patch Changes

- Updated dependencies [82cecae]
- Updated dependencies [bb6cf6c]
  - @clario/core@0.3.1
  - @clario/schema@0.3.0

## 0.1.1

### Patch Changes

- Updated dependencies [8305153]
  - @clario/schema@0.2.0
  - @clario/core@0.3.0

## 0.1.0

### Minor Changes

- ad95b05: First release: `detectEntries` finds where execution starts, with `node-bin` (package bins), `express` (routes, including `route()` and nested `use()` prefixes), `commander` (CLI commands) and `fallback` (exported functions nothing calls).

### Patch Changes

- Updated dependencies [ad95b05]
- Updated dependencies [990a73b]
  - @clario/core@0.2.0
