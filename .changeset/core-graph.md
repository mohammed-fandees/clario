---
"@clario/core": minor
---

First release of the core: the `LanguageAdapter` contract and `assembleGraph`, which merges adapter results, sorts them into file order, gives each edge a short content-hash id, and rejects dangling or duplicate entries with a `GraphError` listing every problem.
