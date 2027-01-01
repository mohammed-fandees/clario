---
"clario": patch
"@clario/core": patch
"@clario/lang-js": patch
---

`clario impact` compares the paths with those at the base. It names routes, pages and commands that are gone, lists exactly the actions a middleware was added to or taken from, and maps deleted files and functions to what ran them. It takes about twice as long as before. In a fresh clone whose `tsconfig.json` extends one a tool writes, such as `.wxt/tsconfig.json`, the aliases are worked out from the files, with a warning, and `clario scan` says how many imports lead to no file.
