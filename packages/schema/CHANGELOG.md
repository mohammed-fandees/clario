# @clario/schema

## 0.8.0

### Minor Changes

- f141fd8: Calls to functions a package wraps are followed: `<Button />` on `const Button = forwardRef(…)` and `getUser(1)` on `const getUser = cache(…)`, from any file. In one app that is 559 links between its own functions that were missing. A function given as a prop says which prop runs it: `run by onClick`.

## 0.7.0

### Minor Changes

- b6c9ea0: React Query mutations run where they are started. A click that calls `save.mutate()` leads to the request and on to `onSuccess`, and a page no longer looks as if it saved something by being opened. Functions in the options of a call go by the variable it is kept in: `remove.mutationFn`. Calls at the same place on a path are in the order they run.

## 0.6.0

### Minor Changes

- ce83eca: Fewer repeated actions. Handlers of one component that do the same thing on the same event are one action, and still found by `clario impact` whichever of them changes. Actions of different apps that share a name say where they are from: `/login (admin)`, `/login (web)`. `clario context /login` lists them to pick from. The list says how many there are (`×11`), and the inspector and `clario context` name them.
- f5bb74f: Long paths are split into views, one per big component or hook, each told once. `clario context` prints a page with its views named, one view by its id (`view:WalkInSheet`), or everything in place with `--whole`. `clario impact` says where in a page a change is: `/dashboard in QueueTodayPanel > WalkInSheet`. Set `views` in `clario.config.json` to change the sizes, or to `false` for whole paths. The format is 1.5.

## 0.5.0

### Minor Changes

- 8c24c19: Markup is read: which component renders which, with its props, and the functions given as props (`onSave={save}`), which belong to the component that wrote them. Calls such as `onSave()` inside a shared component no longer count as unknown when some element gives them. The format is 1.4, with a new `renders` edge kind.

## 0.4.1

### Patch Changes

- d084872: What each kind of edge means is described once, in `edgeBehavior` of `@clario/schema`, and the CLI, the engine and the viewer read it from there. Maps stay the same. A map from a newer Clario with an edge kind this version doesn't know now follows it only where a path lists it. `FOLLOWED_EDGE_KINDS` is gone from `@clario/core`.

## 0.4.0

### Minor Changes

- 5a8bdd5: Express is read the way projects write it. Routes are found when the router comes from `require` used in place, a class, a function that returns it or a parameter, when handlers are wrapped (`asyncHandler(fn)`), bound or in a list, when `route()` calls are chained, and when paths are built from constants. A router mounted without a path keeps the prefix above it. The middleware a request passes through is now on its path, so `clario impact` on a guard lists the routes behind it. Error handlers and catch-all handlers get actions of their own. The format is 1.3, with a new `next` edge kind.

## 0.3.1

### Patch Changes

- 47f645f: `validate` now rejects a span that ends before it starts and an edge id that is not the sha1 of its edge, as the format already said. Not a format change, so no version bump of the format.

## 0.3.0

### Minor Changes

- bb6cf6c: `clario query` and `clario context` now find calls between workspace packages wherever the map is kept and wherever you run them from. The scan lists each package's name and folder in the map, so the `.cgraph` format moves to 1.2.0 with an optional `project.packages`. Older maps still work from inside their project; away from it, the CLI now says that calls between packages are left out instead of answering "Nothing calls".

## 0.2.0

### Minor Changes

- 8305153: Features can carry an icon. Set `icon` on a feature rule in `clario.config.json`; the `.cgraph` format moves to 1.1.0 with an optional `feature.icon`.

## 0.1.0

### Minor Changes

- 0907f79: Add the `.cgraph` format v1.0.0: TypeScript types, `parseCgraph` (version gate, JSON Schema validation, reference integrity checks) and the standard JSON Schema at `@clario/schema/cgraph.schema.json`.
