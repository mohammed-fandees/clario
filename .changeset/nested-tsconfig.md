---
"clario": minor
"@clario/core": patch
"@clario/detectors": patch
"@clario/lang-js": minor
---

Aliases are read from the `tsconfig.json` or `jsconfig.json` nearest to each file, so a monorepo scanned from its root follows `@/…` in every app. Aliases in `clario.config.json` now link calls too, not only imports. A function called where it is written, `(() => { … })()`, and what `useEffect` returns to clean up are on the path.
