# Releasing Clario

Clario follows [Semantic Versioning](https://semver.org). [Changesets](https://github.com/changesets/changesets)
owns version numbers and changelogs; nobody edits a `version` field by hand.

## How a change ships

1. A PR that changes a package under `packages/` adds a changeset (`pnpm changeset`): which
   packages, `patch` / `minor` / `major`, and one or two lines written for users of that package.
2. The PR is squash-merged into `main` once CI is green.
3. The **Release** workflow (`.github/workflows/release.yml`) runs on every push to `main`. While
   changesets are pending it opens or updates the **`chore: version packages`** PR, which bumps
   versions and writes each package's `CHANGELOG.md`.
4. Merging that PR runs the workflow again. With no changesets left, it publishes every public
   package that has a new version to npm (with provenance), tags it as `<name>@<version>`, and
   creates a GitHub release from its changelog section.

Packages marked `"private": true` are versioned and get changelogs but are not published or tagged.
`clario` is the only public package: it bundles the `@clario/*` libraries, which stay private (versioned and changelogged, never published) until they have a use outside the CLI.

## Checks before publishing

- CI's **Release dry run** job runs the same versioning step on every PR, so a broken changeset
  fails the PR instead of the release.
- The Release workflow runs `pnpm check` before it versions or publishes anything.

## Repository requirements

- **Actions → General → Workflow permissions:** "Allow GitHub Actions to create and approve pull
  requests" must be on, or step 3 fails after pushing the `changeset-release/main` branch.
- PRs opened with `GITHUB_TOKEN` don't trigger other workflows, so CI doesn't run on the version
  PR until someone closes and reopens it. The `main` ruleset lets the repository admin bypass required checks to merge it. Moving the
  workflow to a GitHub App token removes that gap.
- Before the first npm publish: create the `@clario` npm org and add this repository as a trusted
  publisher for each package.
