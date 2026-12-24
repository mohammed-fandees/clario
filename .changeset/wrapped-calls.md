---
"clario": minor
"@clario/detectors": minor
"@clario/lang-js": minor
"@clario/schema": minor
---

Calls to functions a package wraps are followed: `<Button />` on `const Button = forwardRef(…)` and `getUser(1)` on `const getUser = cache(…)`, from any file. In one app that is 559 links between its own functions that were missing. A function given as a prop says which prop runs it: `run by onClick`.
