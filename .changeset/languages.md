---
"clario": patch
"@clario/core": patch
"@clario/lang-js": patch
---

Everything the CLI knew about JavaScript projects (which folders to skip, the manifest, the entry module, reading top-level declarations) now comes from the JavaScript adapter, so another language can bring its own. Maps and output stay the same.
