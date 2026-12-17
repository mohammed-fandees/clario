---
'@clario/core': patch
'@clario/lang-js': patch
'clario': patch
---

A file that is nested too deeply (generated code, a very long operator chain) is now skipped with a message naming it, instead of stopping the whole scan.
