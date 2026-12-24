---
"clario": minor
"@clario/core": minor
"@clario/detectors": minor
---

Next.js apps are read: every page is an action with its address, `/dashboard/bookings/:id`, behind its layouts, and so is every method of a route file, `POST /api/bookings`. Error, not-found and loading files, layouts and the middleware are there too, and the `pages` folder with `_app` and `getServerSideProps`. Actions are grouped by the first part of their address that is no parameter, so `/:locale/admin` is under Admin.
