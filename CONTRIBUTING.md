# Contributing

> External pull requests open once a Contributor License Agreement (CLA) is in place. Issues are welcome now. Report security problems privately, as described in [SECURITY.md](SECURITY.md).

## Workflow

1. Branch from `main`.
2. **Write the test first.** Run it and confirm it fails for the expected reason (an assertion, not a typo or missing import, once the module exists).
3. Write the smallest code that makes it pass. Refactor with the test green.
4. `pnpm check` must pass locally.
5. Update the docs the change touches (README, `docs/*`, CLI `--help`) in the same PR. They always
   describe what the code does now.
6. If a package under `packages/` changed, add a changeset: `pnpm changeset`.
7. Open a PR and fill in the template. PRs are squash-merged, so the PR title becomes the commit on `main`. Titles and commit messages follow [Conventional Commits](https://www.conventionalcommits.org) (`feat:`, `fix:`, `test:`, `chore:` …). Hooks check this locally.

## Test rules

- Assert behaviour through public APIs. Don't mock our own modules.
- Prefer explicit expected values. Snapshots only for large regression outputs, and review every snapshot diff like code.
- Analyzer tests use real fixture projects in `fixtures/`, one concern per fixture.
- Graph algorithms also get property tests (fast-check).

See [docs/EXECUTION-PLAN.md](docs/EXECUTION-PLAN.md) for the full rules.

## Package rules

`tooling/workspace-check` enforces these in CI:

- Names are `clario` or `@clario/*`, ESM only, Apache-2.0, Node `>=22`, ship only `dist`.
- `repository` points at this repo and the package's own folder (npm provenance checks it).
- Internal dependencies use `workspace:^`.
- Layer boundaries follow `ALLOWED_INTERNAL_DEPS` (mirrors the architecture doc). A new package must be added there first.
- `core`, `detectors`, `cli` and `viewer` never compare an edge's kind. They ask `edgeBehavior` in `@clario/schema` what it means.
- What Clario knows about a library lives in one file of `packages/detectors/src/plugins`, and plugins never import each other. [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) 4.4 says how to add one.

## Releases

Changesets drives versioning. See [docs/RELEASING.md](docs/RELEASING.md).
