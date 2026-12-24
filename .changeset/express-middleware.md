---
"clario": minor
"@clario/core": minor
"@clario/detectors": minor
"@clario/lang-js": minor
"@clario/schema": minor
"@clario/viewer": minor
---

Express is read the way projects write it. Routes are found when the router comes from `require` used in place, a class, a function that returns it or a parameter, when handlers are wrapped (`asyncHandler(fn)`), bound or in a list, when `route()` calls are chained, and when paths are built from constants. A router mounted without a path keeps the prefix above it. The middleware a request passes through is now on its path, so `clario impact` on a guard lists the routes behind it. Error handlers and catch-all handlers get actions of their own. The format is 1.3, with a new `next` edge kind.
