# `.cgraph` format — v1 (draft)

One JSON document, two reading levels:

1. **Summary layer** (`project`, `features`, `actions`) — small, human-readable IDs. An agent can read just this part and understand what the project does and where each feature starts.
2. **Graph layer** (`modules`, `nodes`, `edges`) — full detail for the viewer, impact analysis and queries.

Rules:

- **Deterministic.** Arrays sorted by `id`; edges sorted by `(from, at)`. Same input, byte-identical output. Diffs in git stay readable.
- **Stable, readable IDs.** `path#Symbol.path`. No line numbers in IDs.
- **References by ID, never by array index.** Slightly larger file, but any slice of the file still makes sense on its own (important for agents and for partial loading).
- **No layout, no source code.** Positions belong to the viewer. Code is read on demand through `span`. `clario scan --embed-source` exists for portable sharing.
- **Spans** are `[startLine, startCol, endLine, endCol]`, lines 1-based, columns 0-based (matches editors' line display and LSP column math).

## Example

```json
{
  "$schema": "https://unpkg.com/@clario/schema/cgraph.schema.json",
  "format": "cgraph",
  "formatVersion": "1.0.0",
  "generator": { "name": "clario", "version": "0.1.0" },
  "project": {
    "name": "shop-api",
    "languages": ["javascript"],
    "commit": "a1b2c3d",
    "generatedAt": "2026-12-08T10:00:00Z"
  },
  "stats": { "modules": 42, "nodes": 318, "edges": 701, "entries": 17, "features": 5 },

  "features": [
    {
      "id": "feat:auth",
      "name": "Auth",
      "source": "route-prefix",
      "actions": ["act:POST /auth/login", "act:POST /auth/logout"],
      "summary": null
    }
  ],

  "actions": [
    {
      "id": "act:POST /auth/login",
      "name": "Log in",
      "feature": "feat:auth",
      "trigger": { "kind": "http", "method": "POST", "path": "/auth/login", "detector": "express" },
      "entry": "src/routes/auth.js#router.post('/auth/login')$0",
      "nodes": [
        "src/routes/auth.js#router.post('/auth/login')$0",
        "src/services/auth.js#AuthService.login",
        "src/repo/users.js#findByEmail",
        "src/lib/token.js#signToken"
      ],
      "steps": [
        { "edge": "e:7f3a", "depth": 1 },
        { "edge": "e:91c2", "depth": 2 },
        { "edge": "e:04bd", "depth": 2 }
      ],
      "externals": ["bcrypt.compare", "jsonwebtoken.sign"]
    }
  ],

  "modules": [
    {
      "id": "src/services/auth.js",
      "language": "javascript",
      "hash": "sha1:9e1c…",
      "imports": [
        { "from": "src/repo/users.js", "names": ["findByEmail"], "kind": "esm" },
        { "from": "pkg:bcrypt", "names": ["default"], "kind": "esm" }
      ],
      "exports": ["AuthService"]
    }
  ],

  "nodes": [
    {
      "id": "src/services/auth.js#AuthService.login",
      "kind": "method",
      "name": "login",
      "module": "src/services/auth.js",
      "span": [12, 2, 38, 3],
      "async": true,
      "exported": true,
      "params": ["email", "password"],
      "tags": []
    },
    {
      "id": "src/lib/logger.js#log",
      "kind": "function",
      "name": "log",
      "module": "src/lib/logger.js",
      "span": [3, 0, 9, 1],
      "params": ["level", "msg"],
      "tags": ["utility"]
    }
  ],

  "edges": [
    {
      "id": "e:91c2",
      "from": "src/services/auth.js#AuthService.login",
      "to": "src/repo/users.js#findByEmail",
      "kind": "call",
      "at": [15, 23],
      "await": true,
      "args": [{ "expr": "email", "param": "email" }],
      "confidence": "certain"
    },
    {
      "id": "e:5d10",
      "from": "src/services/order.js#placeOrder",
      "to": "src/listeners/mail.js#sendReceipt",
      "kind": "event",
      "via": "order:placed",
      "at": [40, 4],
      "confidence": "likely"
    }
  ]
}
```

## Enumerations

| Field | Values |
|---|---|
| `node.kind` | `function`, `method`, `callback`, `constructor`, `module-init`, `external`, `dynamic` |
| `node.tags` | `utility`, `entry`, `test`, `generated`, `deprecated` (open set, namespaced custom tags allowed: `x-myteam:foo`) |
| `edge.kind` | `call`, `new`, `passes` (function passed as value), `invokes` (callee runs its param), `then`, `event`, `dynamic` |
| `edge.confidence` | `certain`, `likely`, `guess`, `unknown` |
| `trigger.kind` | `http`, `cli`, `event`, `ui`, `cron`, `bin`, `export`, `test` |
| `feature.source` | `config`, `route-prefix`, `directory`, `community`, `ai` |

## Edge ID

`e:` + first 4–8 hex chars of `sha1(from|to|kind|at)`, lengthened only on collision. Short for tokens, stable across runs.

## Versioning

- `formatVersion` follows semver. Additive optional fields → minor. Renames/removals → major.
- `@clario/schema` ships `migrate(doc)` that upgrades any older major to the current one. Consumers call it before reading.
- Unknown fields must be ignored by readers (forward compatibility). Custom data goes under `x-*` keys.

## Size budget

Target for a 50k LOC project: summary layer under ~15 KB, whole file under ~1.5 MB. If the summary layer alone grows too big for an agent, that is the signal to use `clario context` / MCP queries, not to shrink the format.
