---
"clario": minor
"@clario/core": minor
"@clario/detectors": minor
"@clario/schema": minor
---

Long paths are split into views, one per big component or hook, each told once. `clario context` prints a page with its views named, one view by its id (`view:WalkInSheet`), or everything in place with `--whole`. `clario impact` says where in a page a change is: `/dashboard in QueueTodayPanel > WalkInSheet`. Set `views` in `clario.config.json` to change the sizes, or to `false` for whole paths. The format is 1.5.
