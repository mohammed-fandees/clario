# @clario/core

## 0.2.0

### Minor Changes

- ad95b05: Adapters now return `calls`: every call site as a language-neutral fact (callee, resolved target, receiver and arguments as values, call chains). Core adds the `EntryDetector` contract and the `CallSite`/`ValueRef` types detectors read.
- 990a73b: Adds `derive`: turns a linked graph and detected entries into actions with ordered steps, `entry` and `utility` tags, and features (config rules, route prefix, directory). Also exports `sliceFrom`, `findUtilities`, `groupFeatures` and `impact` (changed file and lines to affected nodes, actions and features).

## 0.1.0

### Minor Changes

- 46c6ca5: First release of the core: the `LanguageAdapter` contract and `assembleGraph`, which merges adapter results, sorts them into file order, gives each edge a short content-hash id, and rejects dangling or duplicate entries with a `GraphError` listing every problem.
