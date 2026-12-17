---
'@clario/lang-js': patch
'clario': patch
---

Routes registered in a loop over a literal list, such as `routes.forEach(([method, path, handler]) => app[method](path, handler))`, now become actions: calls inside a `forEach` callback are read once per row.
