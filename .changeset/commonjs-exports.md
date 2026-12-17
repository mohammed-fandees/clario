---
'@clario/lang-js': patch
'@clario/detectors': patch
'clario': patch
---

Functions a CommonJS file exports through `module.exports` or `exports.x` are now exported nodes, so a library written that way gets an action for each of them.
