# @clario/viewer

## 0.10.2

### Patch Changes

- Updated dependencies [f141fd8]
  - @clario/schema@0.8.0
  - @clario/host-bridge@0.4.2

## 0.10.1

### Patch Changes

- Updated dependencies [b6c9ea0]
  - @clario/schema@0.7.0
  - @clario/host-bridge@0.4.1

## 0.10.0

### Minor Changes

- b270ec1: Slow work shows a progress bar. In the terminal, `clario scan` and `clario impact` say how far they are; nothing is drawn in CI, in a pipe or with `--json`. In the viewer, so do reading the map, laying out a path, loading code and taking in a new scan.
- b270ec1: Big pages are readable at first glance. A function that calls a great many shows the ten that do the most, and the rest on a click (`39 more`). Laying out a path is several times faster, and switching between Split and Combined opens at a size that can be read.

### Patch Changes

- Updated dependencies [b270ec1]
  - @clario/host-bridge@0.4.0

## 0.9.0

### Minor Changes

- ce83eca: The viewer walks views: a view is one card you go into, the breadcrumb leads back, and a switch shows the page split into its views or combined. Views are listed under the open page. Long paths open at a size that can be read, and the list scrolls to the action a link opens. Views that most pages share, such as dialogs, are listed apart from a page's own.

### Patch Changes

- Updated dependencies [ce83eca]
- Updated dependencies [f5bb74f]
  - @clario/schema@0.6.0
  - @clario/host-bridge@0.3.3

## 0.8.0

### Minor Changes

- 8c24c19: Markup is read: which component renders which, with its props, and the functions given as props (`onSave={save}`), which belong to the component that wrote them. Calls such as `onSave()` inside a shared component no longer count as unknown when some element gives them. The format is 1.4, with a new `renders` edge kind.

### Patch Changes

- Updated dependencies [8c24c19]
  - @clario/schema@0.5.0
  - @clario/host-bridge@0.3.2

## 0.7.1

### Patch Changes

- d084872: What each kind of edge means is described once, in `edgeBehavior` of `@clario/schema`, and the CLI, the engine and the viewer read it from there. Maps stay the same. A map from a newer Clario with an edge kind this version doesn't know now follows it only where a path lists it. `FOLLOWED_EDGE_KINDS` is gone from `@clario/core`.
- Updated dependencies [d084872]
  - @clario/schema@0.4.1

## 0.7.0

### Minor Changes

- 5a8bdd5: Express is read the way projects write it. Routes are found when the router comes from `require` used in place, a class, a function that returns it or a parameter, when handlers are wrapped (`asyncHandler(fn)`), bound or in a list, when `route()` calls are chained, and when paths are built from constants. A router mounted without a path keeps the prefix above it. The middleware a request passes through is now on its path, so `clario impact` on a guard lists the routes behind it. Error handlers and catch-all handlers get actions of their own. The format is 1.3, with a new `next` edge kind.

### Patch Changes

- Updated dependencies [5a8bdd5]
  - @clario/schema@0.4.0
  - @clario/host-bridge@0.3.1

## 0.6.0

### Minor Changes

- b08182f: The viewer says when the code has changed since the scan: how many files, which ones, and what to run. Code from an edited file is marked, since its lines may be off. After a new `clario scan` the open page updates by itself and stays on the same action and step.

### Patch Changes

- Updated dependencies [b08182f]
  - @clario/host-bridge@0.3.0

## 0.5.0

### Minor Changes

- 3975596: The viewer's search finds functions, not only actions: by name, class or file. Picking one opens the path that reaches it, at that step. A function no action is known to run is shown too, and says so. Enter opens the first result and the arrow keys walk the list.

## 0.4.0

### Minor Changes

- 6a528c4: Long paths stay readable. A path of more than 40 steps starts folded: each card shows how many functions it calls and opens in place, and "Open a level" shows the next ones. The map follows the current step, the timeline becomes a slider when there are many steps, and picking a function from the panel opens the path to it. The legend now explains the red dotted arrows: calls whose target is unknown.
- 3b47dfc: The side panels resize: drag an edge, use the arrow keys, or double click to reset. The Path list is indented by who calls whom and opens long paths in place. The Step panel shows where the call came from, puts the code above the list of callers, groups repeated calls, and says plainly when a function is a callback, isn't on the path, or has an unknown target. Scrollbars are slim and follow the theme.

## 0.3.3

### Patch Changes

- 6a6e557: Viewer fixes: a function called more than once shows the arguments of the call the path is on, not those of its first call. "From the request" is only said for HTTP routes. The browser's Back button returns to the action before. The Path list follows the current step, and node and action names show in full on hover. "Open in editor" now works on Windows with VS Code, Cursor, VSCodium and Windsurf.

## 0.3.2

### Patch Changes

- bae9d84: Paths now go inside callbacks: a function given to `map`, `setTimeout`, `new Promise`, a database transaction or an options object is followed as `likely` or `guess`. Calls through an interface reach the classes that implement it, and calls on an object a package made (`prisma.user.findMany()`) show up as package calls. Calls that can't be followed are recorded by name. `clario scan` prints how many of your functions the paths reach, and `clario impact` names changed functions no known path runs (`unmapped` in `--json`) instead of only saying "none".

## 0.3.1

### Patch Changes

- Updated dependencies [bb6cf6c]
  - @clario/schema@0.3.0
  - @clario/host-bridge@0.2.1

## 0.3.0

### Minor Changes

- 292bf5b: Repeated calls are merged on the map: calls that follow each other on the path share one arrow with a `×N` count next to its head, and the same calls are one step on the timeline and in the Path list. A switch on the map picks "In a row" (the default) or "All", which also merges calls that something else separates.

## 0.2.0

### Minor Changes

- 2dbdb14: Add the canvas: a left-to-right layout of the chosen action where each callee sits in the column after its caller, node cards with state, solid, dashed and dotted calls, a packet that travels each step, and fit, zoom and pan. The step is kept in the address bar.
- 787a0fa: Add the timeline and the inspector: Previous, Play and Next, a tick for every step, 1x, 2x and 0.5x speed, and the J, K, arrow, Space and O keys. The inspector has Step and Path tabs, shows what each function received, what it calls and who calls it, and reads its code with Shiki through the host bridge.
- 20ef661: Add the viewer app shell and the host bridge it loads maps through.
- bc4c2ac: Add the feature tree: icons, curved action elbows, search with `/` and Ctrl/Cmd+K, a noise line, and the selected action kept in the address bar.

### Patch Changes

- Updated dependencies [20ef661]
  - @clario/host-bridge@0.2.0
