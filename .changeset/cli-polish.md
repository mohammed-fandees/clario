---
"clario": patch
"@clario/core": patch
---

Scans skip `test/`, `tests/`, `fixtures/` and `__mocks__` folders by default. In a monorepo, features are named after each package instead of `packages` or `apps`. `clario context` shows where same-named actions live and asks which one you mean instead of picking one.
