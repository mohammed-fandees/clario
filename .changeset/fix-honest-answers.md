---
"clario": patch
"@clario/core": patch
"@clario/lang-js": patch
---

Clario says where its answers end. `clario impact` names the actions to check when the calls that set up routes or middleware changed, names the files that still import a deleted one instead of saying no actions are affected, and says which functions count as actions only because no call to them was found. `clario query callers` no longer says flatly that nothing calls a function. `clario scan` says how many functions are reached only from such exports and when paths stop at the depth limit. An unknown option is refused with exit code 2; it used to be ignored.
