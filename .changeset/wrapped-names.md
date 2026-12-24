---
"clario": minor
"@clario/lang-js": minor
---

A function given to a wrapper goes by the name of the result: `const requireUser = createMiddleware(async …)` is `requireUser`, no longer `createMiddleware()$0`. The same for `useCallback`, `memo`, `forwardRef`, `debounce` and wrappers of your own, so paths, `clario context` and the names of actions say what a function is for.

The name of an action no longer repeats itself: `ChangePassword · submit: handleSubmit` is `ChangePassword · submit`.
