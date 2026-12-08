---
"@clario/lang-js": minor
---

Link calls across a project with `analyzeProject` (also exposed as `jsAdapter`). Direct calls, methods on typed receivers, constructors, package calls, callbacks (`passes`/`invokes`), promise chains, events and computed calls become edges, each with its call site, awaited flag, arguments mapped to parameters, and a confidence level.
