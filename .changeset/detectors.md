---
"@clario/detectors": minor
---

First release: `detectEntries` finds where execution starts, with `node-bin` (package bins), `express` (routes, including `route()` and nested `use()` prefixes), `commander` (CLI commands) and `fallback` (exported functions nothing calls).
