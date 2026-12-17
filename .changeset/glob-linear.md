---
'@clario/core': patch
'clario': patch
---

A `*` in a feature rule of `clario.config.json` is matched in one pass, so a pattern with many stars can't hang the scan.
