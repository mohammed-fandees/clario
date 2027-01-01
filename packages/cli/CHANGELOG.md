# clario

## 0.23.7

### Patch Changes

- d507103: `clario impact` compares the paths with those at the base. It names routes, pages and commands that are gone, lists exactly the actions a middleware was added to or taken from, and maps deleted files and functions to what ran them. It takes about twice as long as before. In a fresh clone whose `tsconfig.json` extends one a tool writes, such as `.wxt/tsconfig.json`, the aliases are worked out from the files, with a warning, and `clario scan` says how many imports lead to no file.

## 0.23.6

### Patch Changes

- 14582fb: Calls that were missing without a mark are in the map: both sides of `ready ? save : skip`, the function in `make(1)(2)`, a named function kept by a package such as `debounce(save)`, getters and setters, and methods that a subclass replaces. Components drawn under another name or through a wrapper are linked, and one picked by a key or out of a list is marked `unknown`.

## 0.23.5

### Patch Changes

- a309efe: The README on npm says what `clario context` prints for an action and for a feature.

## 0.23.4

### Patch Changes

- 1233124: Entry points that were missing from the map are found: routes on `require('express').Router()`, in a `for…of` loop or behind a spread list of middleware, Hono's `openapi` and `createHandlers`, Next.js route methods defined in another file and components loaded with `next/dynamic`, React Router routes that load a whole file, and commands of a command, which now go by both names, `db push`. A function between the tags of a component is on the path like one in a prop.

## 0.23.3

### Patch Changes

- ac9e276: Calls on what a `Map`, a list, a promise, a React ref, state or a context holds lead to their function, and so do calls on a file loaded with `await import()`, `fn.call`, `fn.apply`, `fn.bind` and template tags of the project. Checked against TypeScript on 9 real projects, missed direct calls and renders went from 309 to 31.

## 0.23.2

### Patch Changes

- de0587d: Clario says where its answers end. `clario impact` names the actions to check when the calls that set up routes or middleware changed, names the files that still import a deleted one instead of saying no actions are affected, and says which functions count as actions only because no call to them was found. `clario query callers` no longer says flatly that nothing calls a function. `clario scan` says how many functions are reached only from such exports and when paths stop at the depth limit. An unknown option is refused with exit code 2; it used to be ignored.

## 0.23.1

### Patch Changes

- 3824a05: The README on npm describes what Clario reads now: Hono, Next.js, React Router and React Query among others.

## 0.23.0

### Minor Changes

- 24994f7: Calls to functions that come out of a hook, a context or a store are followed: `const { can } = useRole()`, `useAuth().logout()`, `useStore((s) => s.show)`. In one app built on stores, 102 of 105 such calls lead to their function, up from 8.

## 0.22.0

### Minor Changes

- f141fd8: Calls to functions a package wraps are followed: `<Button />` on `const Button = forwardRef(…)` and `getUser(1)` on `const getUser = cache(…)`, from any file. In one app that is 559 links between its own functions that were missing. A function given as a prop says which prop runs it: `run by onClick`.

## 0.21.0

### Minor Changes

- fc15e63: Features are named after what they are about, not after the app they are in. The folder inside `features/`, `modules/` or `domains/` names the feature, and what is clicked in a page file goes with the page. In a monorepo, one feature called Business with 249 actions became Queue management, Prescriptions, Patients and others.

## 0.20.0

### Minor Changes

- 146e1e2: Next.js apps are read: every page is an action with its address, `/dashboard/bookings/:id`, behind its layouts, and so is every method of a route file, `POST /api/bookings`. Error, not-found and loading files, layouts and the middleware are there too, and the `pages` folder with `_app` and `getServerSideProps`. Actions are grouped by the first part of their address that is no parameter, so `/:locale/admin` is under Admin.

## 0.19.0

### Minor Changes

- b6c9ea0: React Query mutations run where they are started. A click that calls `save.mutate()` leads to the request and on to `onSuccess`, and a page no longer looks as if it saved something by being opened. Functions in the options of a call go by the variable it is kept in: `remove.mutationFn`. Calls at the same place on a path are in the order they run.

## 0.18.0

### Minor Changes

- 5b1fb96: `clario impact` names copies left behind: when a function changes and another file still has what it was before, line for line, it says so, in the text, the pull request comment and the JSON (`copies`). Functions of six lines and more count, and removing a copy in favour of a shared function is not reported.
- 5b1fb96: A function given to a wrapper goes by the name of the result: `const requireUser = createMiddleware(async …)` is `requireUser`, no longer `createMiddleware()$0`. The same for `useCallback`, `memo`, `forwardRef`, `debounce` and wrappers of your own, so paths, `clario context` and the names of actions say what a function is for.
  
  The name of an action no longer repeats itself: `ChangePassword · submit: handleSubmit` is `ChangePassword · submit`.

## 0.17.0

### Minor Changes

- 5e9d7cf: Hono apps are read: each route is an action, under the paths its app is mounted on, with the middleware a request goes through first. Chained calls, `route`, `basePath`, `on`, `onError` and `notFound` are known. Express routers whose routes are chained onto `Router()` are now found under the path they are mounted on.

## 0.16.0

### Minor Changes

- 9a2cf3d: No project comes out empty because its framework is not known yet. A file that does something when it is loaded and that nothing imports, such as a browser's `main.ts`, a worker, a serverless function or a seed script, gets an action of its own. Actions named after files that share a name say the whole path when the folder does not tell them apart.

## 0.15.1

### Patch Changes

- 1ed417e: Ctrl+C stops `clario scan` and `clario impact` at once. They used to carry on to the end and write the map anyway.

## 0.15.0

### Minor Changes

- b270ec1: Slow work shows a progress bar. In the terminal, `clario scan` and `clario impact` say how far they are; nothing is drawn in CI, in a pipe or with `--json`. In the viewer, so do reading the map, laying out a path, loading code and taking in a new scan.
- b270ec1: Big pages are readable at first glance. A function that calls a great many shows the ten that do the most, and the rest on a click (`39 more`). Laying out a path is several times faster, and switching between Split and Combined opens at a size that can be read.

## 0.14.0

### Minor Changes

- ce83eca: Fewer repeated actions. Handlers of one component that do the same thing on the same event are one action, and still found by `clario impact` whichever of them changes. Actions of different apps that share a name say where they are from: `/login (admin)`, `/login (web)`. `clario context /login` lists them to pick from. The list says how many there are (`×11`), and the inspector and `clario context` name them.
- ce83eca: The viewer walks views: a view is one card you go into, the breadcrumb leads back, and a switch shows the page split into its views or combined. Views are listed under the open page. Long paths open at a size that can be read, and the list scrolls to the action a link opens. Views that most pages share, such as dialogs, are listed apart from a page's own.
- f5bb74f: Long paths are split into views, one per big component or hook, each told once. `clario context` prints a page with its views named, one view by its id (`view:WalkInSheet`), or everything in place with `--whole`. `clario impact` says where in a page a change is: `/dashboard in QueueTodayPanel > WalkInSheet`. Set `views` in `clario.config.json` to change the sizes, or to `false` for whole paths. The format is 1.5.

### Patch Changes

- ce83eca: Aliases are also found when the root `tsconfig.json` only refers to the config that has them, as Vite projects do.

## 0.13.0

### Minor Changes

- 5c6262b: Aliases are read from the `tsconfig.json` or `jsconfig.json` nearest to each file, so a monorepo scanned from its root follows `@/…` in every app. Aliases in `clario.config.json` now link calls too, not only imports. A function called where it is written, `(() => { … })()`, and what `useEffect` returns to clean up are on the path.

## 0.12.0

### Minor Changes

- 8c24c19: Markup is read: which component renders which, with its props, and the functions given as props (`onSave={save}`), which belong to the component that wrote them. Calls such as `onSave()` inside a shared component no longer count as unknown when some element gives them. The format is 1.4, with a new `renders` edge kind.
- 14cf07a: With React Router, every page is an action named by its path, from route objects and `<Route>` elements, behind the layouts and guards around it. A layout is an action of its own. Scans are also faster: a package is looked up on disk once per folder, which halves the time of a big project.
- 14cf07a: React apps are read: where they are mounted, components behind `memo`, `forwardRef` and `lazy`, functions kept by `useCallback`, and each event that does something as an action, such as `BookingForm · submit: createBooking`.

### Patch Changes

- e271460: Everything the CLI knew about JavaScript projects (which folders to skip, the manifest, the entry module, reading top-level declarations) now comes from the JavaScript adapter, so another language can bring its own. Maps and output stay the same.

## 0.11.0

### Minor Changes

- 0d1ce7e: An app inside a monorepo is read when you scan from the root: Express and Commander are recognised by what the code imports, not by the root `package.json`. Before, such a scan found no routes and no commands. Listeners registered in a loop over a literal list are now linked to their events. Inside, everything Clario knows about a library is one plugin, which can now add links between functions as well as entry points.

## 0.10.1

### Patch Changes

- d084872: What each kind of edge means is described once, in `edgeBehavior` of `@clario/schema`, and the CLI, the engine and the viewer read it from there. Maps stay the same. A map from a newer Clario with an edge kind this version doesn't know now follows it only where a path lists it. `FOLLOWED_EDGE_KINDS` is gone from `@clario/core`.
- 7aea020: A package whose types are installed separately goes by its own name: `@types/express` is `express`. Before, a TypeScript project with `@types/express` installed got no Express routes at all.

## 0.10.0

### Minor Changes

- 5a8bdd5: Express is read the way projects write it. Routes are found when the router comes from `require` used in place, a class, a function that returns it or a parameter, when handlers are wrapped (`asyncHandler(fn)`), bound or in a list, when `route()` calls are chained, and when paths are built from constants. A router mounted without a path keeps the prefix above it. The middleware a request passes through is now on its path, so `clario impact` on a guard lists the routes behind it. Error handlers and catch-all handlers get actions of their own. The format is 1.3, with a new `next` edge kind.

## 0.9.0

### Minor Changes

- b08182f: The viewer says when the code has changed since the scan: how many files, which ones, and what to run. Code from an edited file is marked, since its lines may be off. After a new `clario scan` the open page updates by itself and stays on the same action and step.

## 0.8.0

### Minor Changes

- 3975596: The viewer's search finds functions, not only actions: by name, class or file. Picking one opens the path that reaches it, at that step. A function no action is known to run is shown too, and says so. Enter opens the first result and the arrow keys walk the list.

## 0.7.0

### Minor Changes

- 6a528c4: Long paths stay readable. A path of more than 40 steps starts folded: each card shows how many functions it calls and opens in place, and "Open a level" shows the next ones. The map follows the current step, the timeline becomes a slider when there are many steps, and picking a function from the panel opens the path to it. The legend now explains the red dotted arrows: calls whose target is unknown.
- 3b47dfc: The side panels resize: drag an edge, use the arrow keys, or double click to reset. The Path list is indented by who calls whom and opens long paths in place. The Step panel shows where the call came from, puts the code above the list of callers, groups repeated calls, and says plainly when a function is a callback, isn't on the path, or has an unknown target. Scrollbars are slim and follow the theme.

## 0.6.1

### Patch Changes

- 6a6e557: Viewer fixes: a function called more than once shows the arguments of the call the path is on, not those of its first call. "From the request" is only said for HTTP routes. The browser's Back button returns to the action before. The Path list follows the current step, and node and action names show in full on hover. "Open in editor" now works on Windows with VS Code, Cursor, VSCodium and Windsurf.

## 0.6.0

### Minor Changes

- bae9d84: Paths now go inside callbacks: a function given to `map`, `setTimeout`, `new Promise`, a database transaction or an options object is followed as `likely` or `guess`. Calls through an interface reach the classes that implement it, and calls on an object a package made (`prisma.user.findMany()`) show up as package calls. Calls that can't be followed are recorded by name. `clario scan` prints how many of your functions the paths reach, and `clario impact` names changed functions no known path runs (`unmapped` in `--json`) instead of only saying "none".

## 0.5.3

### Patch Changes

- 8d75f53: `--help` now explains every command with a description, examples and notes, and `-h`, `-v` and `clario help <command>` work. New short options: `-o` and `-p` for `view`, `-b`, `-j` and `-m` for `impact`, and `-j` for `query`. `clario --update` installs the latest version from npm.

## 0.5.2

### Patch Changes

- f8be18d: A `bin` file that only imports the file that starts the program now gets an action: the entry is the nearest imported file that runs code at its top level.
- f48a126: Functions a CommonJS file exports through `module.exports` or `exports.x` are now exported nodes, so a library written that way gets an action for each of them.
- 230235e: A scan no longer drops source folders named `build`, `out` or `test` deeper than a package root, follows `.gitignore` files in subfolders, and lists the folders it skipped.
- 7ddeb71: New maps no longer carry a `$schema` URL, since the schema was never served there.
- 0f6296c: `clario impact` lists changed configuration files (package.json, YAML, TOML, .env) that the map doesn't cover, in text, `--json` (as `config`) and `--markdown`.
- 0e0fa3a: `clario impact` now maps a changed top-level `const`, class or enum to the functions that read it, in the same file and in files that import it, instead of saying no function changed.
- 6c3484c: The viewer refuses a `POST /api/open` body over 4 KB with 413, reading no more of it than that.
- 46809fa: `clario query` escapes control characters in the names and messages it prints, as `context` does.
- 000753c: Routes registered in a loop over a literal list, such as `routes.forEach(([method, path, handler]) => app[method](path, handler))`, now become actions: calls inside a `forEach` callback are read once per row.
- fc5ef8b: A scan no longer rebuilds the graph for every action: it is indexed once, edge ids are found with a map, and each file is read from disk once by the analyzer. A scan with thousands of actions is linear instead of quadratic.
- 28ecd70: A file that starts with a shebang or checks whether it is the main module (`require.main === module`, `import.meta.main`) now gets an action named after the file, so scripts without a `bin` entry are mapped.
- 47f645f: `validate` now rejects a span that ends before it starts and an edge id that is not the sha1 of its edge, as the format already said. Not a format change, so no version bump of the format.
- a875a1e: `clario view` help now says it serves the map and prints the address, and that only `--open` launches a browser.
- 0dfb9ff: A scan and `impact` now warn on stderr about a file with a syntax error, naming the file and the first error, and keep scanning.

## 0.5.1

### Patch Changes

- 604382c: `clario context` now escapes control characters in every name it prints, so a name from the code can't recolour the terminal or inject lines into the digest.
- 9ccf84b: A `*` in a feature rule of `clario.config.json` is matched in one pass, so a pattern with many stars can't hang the scan.
- 5a25be1: The viewer now sends a Content-Security-Policy that allows scripts only from itself and the one inline theme script, which it hashes.
- 2d32c53: The viewer now serves and opens only files the map lists, and never dotfiles or `.git`. A map that names a path outside the project no longer makes the package lookup read a `package.json` there.

## 0.5.0

### Minor Changes

- bb6cf6c: `clario query` and `clario context` now find calls between workspace packages wherever the map is kept and wherever you run them from. The scan lists each package's name and folder in the map, so the `.cgraph` format moves to 1.2.0 with an optional `project.packages`. Older maps still work from inside their project; away from it, the CLI now says that calls between packages are left out instead of answering "Nothing calls".

### Patch Changes

- 82cecae: A file that is nested too deeply (generated code, a very long operator chain) is now skipped with a message naming it, instead of stopping the whole scan.
- 388085f: `clario impact` no longer lets the project's git config start programs. A crafted `.git/config` could run a command through `core.fsmonitor`, hooks, filter drivers, credential helpers or a partial clone's fetch. Git now runs with those keys switched off, submodules ignored and fetching disabled.

## 0.4.3

### Patch Changes

- 30366f6: `clario query callers` now finds callers and resolves names for functions in other workspace packages even when the map is saved outside the project folder.

## 0.4.2

### Patch Changes

- 8232210: `clario context` now explains any function, not only actions and features: where it is, who calls it, what it calls, and which entry points reach it.
- d40f192: The npm page now links to the documentation site and the issue tracker.
- e9b8797: `clario query` now counts calls made through a workspace package (`import { x } from '@scope/pkg'`) as calls to the function itself.
- 3134b4b: The npm page shows the viewer and every command, `clario view` included.

## 0.4.1

### Patch Changes

- 292bf5b: Stop scanning `.claude/`. Agent worktrees there are full copies of the project, so a scan used to list every action once per copy and add a "Claude" feature.

## 0.4.0

### Minor Changes

- bbff514: Add `clario impact --markdown`, which prints the impact of a diff as a pull request comment with a hidden marker line, so CI can edit one comment instead of adding a new one on every push.

## 0.3.0

### Minor Changes

- e892742: Add `clario view`: serves the map and the viewer on 127.0.0.1, and opens a function in your editor with `O`. It reads source only from inside the project folder, and starts the editor without a shell.

## 0.2.0

### Minor Changes

- 8305153: Features can carry an icon. Set `icon` on a feature rule in `clario.config.json`; the `.cgraph` format moves to 1.1.0 with an optional `feature.icon`.

## 0.1.1

### Patch Changes

- dcf2eeb: Scans skip `test/`, `tests/`, `fixtures/` and `__mocks__` folders by default. In a monorepo, features are named after each package instead of `packages` or `apps`. `clario context` shows where same-named actions live and asks which one you mean instead of picking one.

## 0.1.0

### Minor Changes

- 896ace1: First release. `clario scan` maps a JavaScript or TypeScript project into a `.cgraph` file, and `validate`, `query callers|callees`, `context` and `impact --base` read it back. Scanning is deterministic and never runs the code it reads.

## 0.0.1

### Patch Changes

- 61ee3e7: Bootstrap the `clario` command with `--version` and `--help`.
