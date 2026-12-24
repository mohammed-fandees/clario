---
"clario": minor
"@clario/lang-js": minor
---

Calls to functions that come out of a hook, a context or a store are followed: `const { can } = useRole()`, `useAuth().logout()`, `useStore((s) => s.show)`. In one app built on stores, 102 of 105 such calls lead to their function, up from 8.
