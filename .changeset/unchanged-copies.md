---
"clario": minor
---

`clario impact` names copies left behind: when a function changes and another file still has what it was before, line for line, it says so, in the text, the pull request comment and the JSON (`copies`). Functions of six lines and more count, and removing a copy in favour of a shared function is not reported.
