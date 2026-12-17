---
'@clario/core': patch
'@clario/lang-js': patch
'@clario/detectors': patch
'clario': patch
---

A file that starts with a shebang or checks whether it is the main module (`require.main === module`, `import.meta.main`) now gets an action named after the file, so scripts without a `bin` entry are mapped.
