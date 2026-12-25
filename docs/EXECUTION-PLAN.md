# Execution plan

The rules the project is built by, what was built, and what comes next. Test-first throughout.

## TDD rules (and how we keep tests honest)

Writing the test first is necessary but not enough to prevent fake tests. A test can be written first and still assert nothing useful. These rules close the gap:

1. **Red for the right reason.** Run the new test before writing code. It must fail with the *expected* assertion error, not an import error or a typo. Paste the failing output in the PR description for non-trivial steps.
2. **Assert behaviour, not implementation.** Tests call public APIs (`extract`, `link`, `slice`, CLI) and check outputs. No mocking of our own modules inside `core`.
3. **Explicit expectations first, snapshots second.** Core cases use hand-written expected values (`expect(ids).toEqual([...])`). Snapshots/golden files are only for regression of large outputs, and a changed golden file must be reviewed in the diff like code. CI fails on `-u` style auto-updates (`vitest --ci`).
4. **Real fixtures, not fake ASTs.** Adapter tests read small real JS projects from `fixtures/`. One concern per fixture (`fixtures/js/arrow-functions`, `fixtures/js/event-emitter`, …).
5. **Property tests for algorithms** (fast-check): every node in a slice is reachable from its entry; `impact(n)` equals reverse reachability; output is identical across two runs (determinism).
6. **Break it on purpose.** Once a test passes, break the code it covers and see it fail. A test that still passes runs but does not check. Mutation testing (Stryker) in a nightly job would do this for every line; it is not set up yet.
7. **Coverage is a floor, not a goal.** 90% lines on `core`/`schema`, 80% on adapters. Coverage alone proves nothing.
8. **Real projects.** CI runs `clario impact` on the pull requests of this repo, except those from forks and Dependabot, whose token is read-only. Before a release that touches the analyzer, the new build and the published one scan the same real projects side by side: functions reached, links, names that repeat, unresolved imports, time. Now and then a random sample of calls is read against the code by hand, since those numbers don't say whether a link is right.

## Test pyramid

| Level | Tool | Scope |
|---|---|---|
| Unit | Vitest | pure functions in `schema`, `core`, detectors |
| Adapter integration | Vitest + `fixtures/` | real files → functions, resolved edges, call facts |
| Pipeline integration | Vitest | fixture project → full `.cgraph` → schema-valid + expected actions/features |
| CLI e2e | Vitest + `execa` | real binary on a temp copy of a fixture; exit codes, stdout JSON, written file |
| Component | Vitest browser mode + Testing Library | sidebar, inspector, timeline behaviour |
| Viewer e2e | Playwright | `clario view` on a fixture: select feature → path lights up → step forward → inspector shows code |

## Milestones

Each step = write failing test(s) → make them pass → refactor → commit. Each milestone = PR(s) + changeset + release.

### M0 — Repo foundation → `v0.0.1`
- pnpm + Turborepo + shared tsconfig + Biome + Vitest preset.
- CI on Ubuntu + Windows, Node 22 + 24: install, lint, typecheck, build, test.
- `tooling/workspace-check`: tested rules for package conventions and layer boundaries (the architecture defines boundaries per package, so checking manifests is enough and avoids another tool that parses TypeScript).
- Changesets release workflow publishing to npm with provenance. The `clario` package stays `"private": true` until M7, so nothing is published before then.
- Conventional Commits with commitlint (lefthook locally, CI on PRs); branch protection on `main` (PR + green CI).
- First tests: the built `clario` binary has a shebang, answers `--version` and `--help`. Proves build → bin → run works end to end.
- Coverage thresholds start in M1, when there is library code to measure.

### M1 — Schema → `@clario/schema@0.1.0`
Tests first:
- valid example document passes; each required field removed fails with a precise path.
- unknown `x-*` fields accepted; unknown enum values rejected; newer minor versions read leniently, other majors rejected.
- reference integrity: unique ids, edge endpoints, modules, action steps, feature ↔ action agreement, stats.
- TS types expose precise unions (`expectTypeOf`, checked by `tsc`).
- the published JSON Schema validates the same documents under Ajv, an independent validator.
Then: schema defined once in TypeBox (types come from it, no codegen), JSON Schema emitted at build, `parseCgraph`.
No `migrate()` yet: there is only one major version, and a migration with nothing to migrate would be untested scaffolding.

### M2 — JS extraction → `@clario/lang-js@0.1.0`
Fixtures and tests first, one per shape: function declaration, arrow/const, async, generator, class method/static/getter, object method, default export, inline callback naming, nested functions.
Each test asserts exact node IDs, kinds, spans and params.
Done with a per-file parse (`ts.createSourceFile`, TypeScript 6). The `LanguageAdapter` session and the `ts.Program` arrive in M3/M4, when module resolution and call linking first need them. The first shared fixture project is `fixtures/js/express-auth`.

### M3 — Module resolution
Tests: named/default/namespace imports, re-exports (`export * from`), CommonJS `require` + `module.exports`, dynamic `import()`, `jsconfig.json` `paths` alias, config-declared bundler alias, unresolvable import → `unresolved` (no throw).
Done with one `ts.Program` per project (`resolveModules`). Bundler aliases arrive as a plain option; reading them from `clario.config.ts` belongs to the CLI (M7). Fixtures: `fixtures/js/resolve-*`, one concern each.

### M4 — Linking and indirect edges → `@clario/core@0.1.0`
Tests: direct cross-file call; method on typed receiver; callback passed and invoked; `.then/.catch` chain ordering; `await` flag; EventEmitter emit/on pairing with `likely` confidence; `obj[key]()` → `dynamic`.
Property tests: determinism, no dangling edge endpoints.
Done: `@clario/core` (`assembleGraph`, adapter contract) and `analyzeProject`/`jsAdapter` in lang-js. Fixtures: `fixtures/js/link-*`, one concern each. The adapter analyzes the whole project in one call instead of the session/`resolveCall` shape first sketched, since the TypeScript checker already holds every file.

### M5 — Entry detectors → `@clario/detectors@0.1.0`
Fixtures: `node-bin`, `express` (with `router.use` prefixes), `commander`, exported-function fallback.
Tests assert trigger metadata (`method`, `path`, command name) and entry node ID.
Done: `@clario/detectors` with `node-bin`, `express`, `commander` and `fallback`, fed by call-site facts from lang-js. End-to-end fixture tests live in `tooling/integration`.

### M6 — Derive: actions, steps, features, noise, impact
Tests: step order follows call-site order and `await`; slice stops at externals and depth limit; logger in 5/5 actions gets `utility`; features grouped by route prefix and directory; config override wins; `impact` on a changed span returns the right actions and features.
Done in `@clario/core` (`derive`, `sliceFrom`, `findUtilities`, `groupFeatures`, `impact`) instead of a new package: it is pure and language-neutral, and the layer order stays as it was. Unit tests in `packages/core/tests/derive/` (one file per concern, with fast-check properties for slices); `tooling/integration/tests/derive.test.ts` runs lang-js → `assembleGraph` → `detectEntries` → `derive` on `fixtures/js/express-auth`, assembles the document and validates it with `parseCgraph`.
Decisions worth knowing: an unawaited call to an async function defers its body in the step order; the depth limit is measured along the shortest path; community detection is left out because the directory rule always produces a group; the config file that supplies feature rules and noise thresholds is read by the CLI in M7, `derive` takes them as plain options.

### M7 — CLI → `clario@0.1.0` (first public release)
e2e tests: `scan` writes a schema-valid file; second run is byte-identical; `validate` exit codes; `query --json` callers/callees; `context auth` prints a compact digest; `impact --base` on a fixture git repo.
Release: README with a 30-second GIF, npm publish, GitHub Release from changesets.
Done in `packages/cli`. The commands are plain functions behind `run(argv, io)`, so tests run them in-process with a temp copy of a fixture; one e2e file drives the built binary. Decisions worth knowing: the config is `clario.config.json` (data, never executed) instead of `clario.config.ts`; `generatedAt` is the only clock value, and a repeat scan keeps the old one when nothing else changed (`SOURCE_DATE_EPOCH` overrides it); `impact` scans the working tree fresh and compares with the merge-base of `--base`, and removed files can't be mapped; exit codes are 0 ok, 1 failure, 2 usage. No GIF was recorded, so the README has none.

### M8 — Viewer → `clario@0.3.0`
Component tests first (sidebar filters, inspector renders params/args, timeline step controls, keyboard shortcuts, reduced-motion path).
Playwright e2e for the full flow. Visual regression on 3 key screens with Playwright screenshots.
`clario view` serves the built viewer via Hono.
Done in `packages/cli` (`src/view`, tests in `tests/view`) and `packages/cli/e2e`. The CLI build copies the viewer into `dist/viewer`. Playwright runs `clario view` on a scanned copy of `fixtures/js/express-auth`: pick an action, step, read code, open in the editor, reload keeps the step, and path escapes are refused. Three screens are compared to baselines in `e2e/screens` (`pnpm --filter clario test:update-screens` rewrites them): they are taken on Windows and skipped elsewhere, because other systems draw text differently. Decisions worth knowing: percent escapes are refused outright rather than decoded again; the editor is started without a shell, so on Windows the program behind a `code.cmd`-style launcher is looked up for VS Code, Cursor, VSCodium and Windsurf, and any other `CLARIO_EDITOR` must point at an executable.

### Since then

| Release | What it added |
|---|---|
| 0.4 and 0.5 | The GitHub Action, merged arrows, scripts and CommonJS as entries, top-level changes in `impact`, a hardened viewer |
| 0.6 to 0.9 | Paths inside callbacks, folded long paths, resizable panels, search over functions, a notice when the map is older than the code |
| 0.10 to 0.13 | Express the way projects write it, the plugin contract, React and React Router, aliases of each app in a monorepo |
| 0.14 to 0.16 | Views, the calls that matter first, progress bars, files that start by themselves |
| 0.17 to 0.20 | Hono, readable names for wrapped functions, copies left behind, React Query, Next.js |
| 0.21 to 0.23 | Features named after what they are about, calls to functions a package wraps, functions out of hooks, contexts and stores |

### Next

1. **Use before features.** Run it on real pull requests, collect what it misses or gets wrong, and fix that first. 1.0 waits for people outside the project to have used it on code of their own.
2. More of what is known to be missing: mutations taken apart with `const { mutate }`, the `matcher` of a Next.js middleware, routes in Fastify, Koa and NestJS.
3. A second language, to prove the adapter contract: Python with FastAPI.
4. `apps/vscode` over `HostBridge`, and `@clario/mcp` over the same queries as `clario context`.

## Release process

- Every PR that changes a published package adds a changeset (`pnpm changeset`).
- Merging to `main` opens/updates a "Version Packages" PR. Merging that PR publishes to npm and creates GitHub Releases with changelogs.
- Pre-1.0: minor = features, patch = fixes. The `.cgraph` `formatVersion` is versioned separately from package versions.

## Definition of done (per PR)

- Tests written first and seen failing for the right reason.
- Lint, typecheck, tests, boundaries green.
- No TODOs, no skipped tests, no `any` without a reason in a comment.
- Changeset added if a package changed.
- Docs updated when behaviour or the format changes.
