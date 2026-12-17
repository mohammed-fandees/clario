# clario

## 0.4.3

### Patch Changes

- 30366f6: `clario query callers` now finds callers and resolves names for functions in other workspace packages even when the map is saved outside the project folder.

## 0.4.2

### Patch Changes

- 8232210: `clario context` now explains any function, not only actions and features: where it is, who calls it, what it calls, and which entry points reach it.
- d40f192: The npm page now links to the documentation site and the issue tracker.
- e9b8797: `clario query` now counts calls made through a workspace package (`import { x } from '@scope/pkg'`) as calls to the function itself.
- 3134b4b: The npm page shows the viewer and every command, `clario view` included.

## 0.4.1

### Patch Changes

- 292bf5b: Stop scanning `.claude/`. Agent worktrees there are full copies of the project, so a scan used to list every action once per copy and add a "Claude" feature.

## 0.4.0

### Minor Changes

- bbff514: Add `clario impact --markdown`, which prints the impact of a diff as a pull request comment with a hidden marker line, so CI can edit one comment instead of adding a new one on every push.

## 0.3.0

### Minor Changes

- e892742: Add `clario view`: serves the map and the viewer on 127.0.0.1, and opens a function in your editor with `O`. It reads source only from inside the project folder, and starts the editor without a shell.

## 0.2.0

### Minor Changes

- 8305153: Features can carry an icon. Set `icon` on a feature rule in `clario.config.json`; the `.cgraph` format moves to 1.1.0 with an optional `feature.icon`.

## 0.1.1

### Patch Changes

- dcf2eeb: Scans skip `test/`, `tests/`, `fixtures/` and `__mocks__` folders by default. In a monorepo, features are named after each package instead of `packages` or `apps`. `clario context` shows where same-named actions live and asks which one you mean instead of picking one.

## 0.1.0

### Minor Changes

- 896ace1: First release. `clario scan` maps a JavaScript or TypeScript project into a `.cgraph` file, and `validate`, `query callers|callees`, `context` and `impact --base` read it back. Scanning is deterministic and never runs the code it reads.

## 0.0.1

### Patch Changes

- 61ee3e7: Bootstrap the `clario` command with `--version` and `--help`.
