---
'@clario/core': patch
'@clario/lang-js': patch
'clario': patch
---

A scan no longer rebuilds the graph for every action: it is indexed once, edge ids are found with a map, and each file is read from disk once by the analyzer. A scan with thousands of actions is linear instead of quadratic.
