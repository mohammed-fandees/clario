# @clario/lang-js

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
