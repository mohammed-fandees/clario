---
"clario": patch
"@clario/core": patch
"@clario/schema": patch
"@clario/viewer": patch
---

What each kind of edge means is described once, in `edgeBehavior` of `@clario/schema`, and the CLI, the engine and the viewer read it from there. Maps stay the same. A map from a newer Clario with an edge kind this version doesn't know now follows it only where a path lists it. `FOLLOWED_EDGE_KINDS` is gone from `@clario/core`.
