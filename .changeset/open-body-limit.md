---
'clario': patch
---

The viewer refuses a `POST /api/open` body over 4 KB with 413, reading no more of it than that.
