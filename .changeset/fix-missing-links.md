---
"clario": patch
"@clario/lang-js": patch
---

Calls on what a `Map`, a list, a promise, a React ref, state or a context holds lead to their function, and so do calls on a file loaded with `await import()`, `fn.call`, `fn.apply`, `fn.bind` and template tags of the project. Checked against TypeScript on 9 real projects, missed direct calls and renders went from 309 to 31.
