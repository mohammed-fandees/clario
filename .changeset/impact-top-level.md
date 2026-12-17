---
'@clario/core': patch
'clario': patch
---

`clario impact` now maps a changed top-level `const`, class or enum to the functions that read it, in the same file and in files that import it, instead of saying no function changed.
