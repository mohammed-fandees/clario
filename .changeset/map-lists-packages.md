---
"clario": minor
"@clario/schema": minor
---

`clario query` and `clario context` now find calls between workspace packages wherever the map is kept and wherever you run them from. The scan lists each package's name and folder in the map, so the `.cgraph` format moves to 1.2.0 with an optional `project.packages`. Older maps still work from inside their project; away from it, the CLI now says that calls between packages are left out instead of answering "Nothing calls".
