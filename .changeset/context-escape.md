---
'clario': patch
---

`clario context` now escapes control characters in every name it prints, so a name from the code can't recolour the terminal or inject lines into the digest.
