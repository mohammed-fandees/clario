---
"clario": minor
"@clario/core": minor
"@clario/lang-js": minor
"@clario/detectors": patch
"@clario/viewer": patch
---

Paths now go inside callbacks: a function given to `map`, `setTimeout`, `new Promise`, a database transaction or an options object is followed as `likely` or `guess`. Calls through an interface reach the classes that implement it, and calls on an object a package made (`prisma.user.findMany()`) show up as package calls. Calls that can't be followed are recorded by name. `clario scan` prints how many of your functions the paths reach, and `clario impact` names changed functions no known path runs (`unmapped` in `--json`) instead of only saying "none".
