---
"clario": minor
"@clario/core": minor
"@clario/lang-js": minor
"@clario/schema": minor
"@clario/viewer": minor
---

Markup is read: which component renders which, with its props, and the functions given as props (`onSave={save}`), which belong to the component that wrote them. Calls such as `onSave()` inside a shared component no longer count as unknown when some element gives them. The format is 1.4, with a new `renders` edge kind.
