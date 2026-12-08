# Working on Clario

Read these first: [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md), [docs/SCHEMA.md](docs/SCHEMA.md),
[docs/EXECUTION-PLAN.md](docs/EXECUTION-PLAN.md), [CONTRIBUTING.md](CONTRIBUTING.md).

## Rules

- **Test first.** Write the test, run it, see it fail for the expected reason, then write the code.
  After it passes, break the code on purpose once to confirm the test catches it.
- `pnpm check` (lint, typecheck, build, test) must pass before a commit.
- Package boundaries are enforced by `tooling/workspace-check`. The viewer never imports core or
  language adapters; it reads `.cgraph` through `@clario/schema` only.
- `@clario/schema` is the single source of truth for the `.cgraph` format. Changing it means
  updating `docs/SCHEMA.md` and the canonical fixture in the same PR.
- The analyzer never executes the code it analyzes.
- Conventional Commits. A change to `packages/*` needs a changeset.
- No TODOs, stubs or comments that narrate a fix. Comments say why, briefly.
- `.private/` holds unpublished business notes. Never commit it or quote it in public files.
