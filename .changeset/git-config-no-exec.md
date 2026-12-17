---
"clario": patch
---

`clario impact` no longer lets the project's git config start programs. A crafted `.git/config` could run a command through `core.fsmonitor`, hooks, filter drivers, credential helpers or a partial clone's fetch. Git now runs with those keys switched off, submodules ignored and fetching disabled.
