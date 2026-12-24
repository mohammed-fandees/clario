---
"clario": minor
"@clario/detectors": minor
---

Hono apps are read: each route is an action, under the paths its app is mounted on, with the middleware a request goes through first. Chained calls, `route`, `basePath`, `on`, `onError` and `notFound` are known. Express routers whose routes are chained onto `Router()` are now found under the path they are mounted on.
