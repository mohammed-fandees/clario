---
"@clario/lang-js": minor
---

Resolve imports and exports across a project with `resolveModules`. ES modules, CommonJS `require`, dynamic `import()`, re-exports, `tsconfig`/`jsconfig` `paths` and bundler aliases all map to project files, `pkg:<name>` or `unresolved:<specifier>`. Type-only imports and exports are left out.
