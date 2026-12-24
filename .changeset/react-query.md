---
"clario": minor
"@clario/core": minor
"@clario/detectors": minor
"@clario/lang-js": minor
"@clario/schema": minor
---

React Query mutations run where they are started. A click that calls `save.mutate()` leads to the request and on to `onSuccess`, and a page no longer looks as if it saved something by being opened. Functions in the options of a call go by the variable it is kept in: `remove.mutationFn`. Calls at the same place on a path are in the order they run.
