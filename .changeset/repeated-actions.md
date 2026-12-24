---
"clario": minor
"@clario/core": minor
"@clario/detectors": minor
"@clario/schema": minor
---

Fewer repeated actions. Handlers of one component that do the same thing on the same event are one action, and still found by `clario impact` whichever of them changes. Actions of different apps that share a name say where they are from: `/login (admin)`, `/login (web)`. `clario context /login` lists them to pick from. The list says how many there are (`×11`), and the inspector and `clario context` name them.
