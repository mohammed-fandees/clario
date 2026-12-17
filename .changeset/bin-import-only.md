---
'@clario/detectors': patch
'clario': patch
---

A `bin` file that only imports the file that starts the program now gets an action: the entry is the nearest imported file that runs code at its top level.
