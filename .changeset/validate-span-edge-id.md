---
'@clario/schema': patch
'clario': patch
---

`validate` now rejects a span that ends before it starts and an edge id that is not the sha1 of its edge, as the format already said. Not a format change, so no version bump of the format.
