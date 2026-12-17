---
'clario': patch
---

The viewer now serves and opens only files the map lists, and never dotfiles or `.git`. A map that names a path outside the project no longer makes the package lookup read a `package.json` there.
