# @clario/core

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
