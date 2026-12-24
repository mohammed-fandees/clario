---
"clario": minor
"@clario/core": minor
"@clario/detectors": minor
"@clario/lang-js": patch
---

An app inside a monorepo is read when you scan from the root: Express and Commander are recognised by what the code imports, not by the root `package.json`. Before, such a scan found no routes and no commands. Listeners registered in a loop over a literal list are now linked to their events. Inside, everything Clario knows about a library is one plugin, which can now add links between functions as well as entry points.
