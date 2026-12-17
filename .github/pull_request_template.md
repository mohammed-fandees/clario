<!--
  The PR title becomes the squash commit on main, so write it as a Conventional Commit:
  "feat(lang-js): resolve path aliases" or "fix(schema): reject empty edge ids".
-->

## Summary

<!-- What changes, in one or two sentences. -->

## Why

<!-- The problem this solves. Link the issue: Closes #123 -->

## How

<!-- Approach, trade-offs, anything a reviewer should look at first. -->

## Testing

<!-- Tests come first: say which test failed before the change and passes now. -->

- [ ] New or changed behaviour has a test that failed before this change
- [ ] `pnpm check` passes locally
- [ ] A changeset is added (`pnpm changeset`) if a package under `packages/` changed
- [ ] Docs match the code after this change (README, `docs/*`, `--help`); say which ones you checked

## Breaking changes

<!-- Changes to the .cgraph format, node ids or CLI flags. Write "None" if there are none. -->

## Contribution licensing

- [ ] I have read [CONTRIBUTING.md](https://github.com/mohammed-fandees/clario/blob/main/CONTRIBUTING.md),
      this is my own work, and I submit it under the Apache License 2.0.
