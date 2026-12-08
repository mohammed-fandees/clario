# @clario/lang-js

## 0.1.0

### Minor Changes

- e764500: Add `extractModule`, which finds every function-like declaration in a JavaScript or TypeScript file (functions, arrows, class members, object methods, callbacks, IIFEs) and returns schema-valid `.cgraph` nodes with stable ids, spans, params and flags.
- a651586: Resolve imports and exports across a project with `resolveModules`. ES modules, CommonJS `require`, dynamic `import()`, re-exports, `tsconfig`/`jsconfig` `paths` and bundler aliases all map to project files, `pkg:<name>` or `unresolved:<specifier>`. Type-only imports and exports are left out.

### Patch Changes

- Updated dependencies [0907f79]
  - @clario/schema@0.1.0
