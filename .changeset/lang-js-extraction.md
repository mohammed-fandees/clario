---
"@clario/lang-js": minor
---

Add `extractModule`, which finds every function-like declaration in a JavaScript or TypeScript file (functions, arrows, class members, object methods, callbacks, IIFEs) and returns schema-valid `.cgraph` nodes with stable ids, spans, params and flags.
