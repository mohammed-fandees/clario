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

## Shipping from your machine

`pnpm ship` does the repetitive part. Write the words in `.ship.md` (ignored by git):

```md
---
title: "fix(cli): say what went wrong"
branch: fix/say-why
bump: patch
note: Errors now say what went wrong.
---

## Summary

The rest of the file is the pull request description.
```

- `title` is the commit and pull request title. `bump` and `note` become the changeset; leave them
  out when nothing under `packages/` changed.
- `pnpm ship` runs `pnpm check`, commits, pushes and opens the pull request, or updates the open
  one. It commits what is staged, or every change except `.claude/` when nothing is.
- `pnpm ship --release` goes on: it waits for the required checks, squash-merges, waits for the
  version pull request, merges that too, and prints the tag that was published.
  `pnpm ship --release 70` does this for a pull request that is already open.

It prints one line per step. When a check fails it prints the lines of the failed task and where the
full output is. It never bypasses a
check, and it makes no tag of its own: versions, tags and the npm publish stay in the Release
workflow, which signs them with provenance. The version pull request may also hold changesets merged earlier.

## Checks before publishing

- CI's **Release dry run** job runs the same versioning step on every PR, so a broken changeset
  fails the PR instead of the release.
- The Release workflow runs `pnpm check` before it versions or publishes anything.

## Repository requirements

- **Actions → General → Workflow permissions:** "Allow GitHub Actions to create and approve pull
  requests" must be on, or step 3 fails after pushing the `changeset-release/main` branch.
- PRs opened with `GITHUB_TOKEN` don't trigger other workflows, so CI doesn't run on the version
  PR until someone closes and reopens it, which `pnpm ship --release` does. The `main` ruleset lets the repository admin bypass required checks to merge it. Moving the
  workflow to a GitHub App token removes that gap.
- Before the first npm publish: create the `@clario` npm org and add this repository as a trusted
  publisher for each package.
