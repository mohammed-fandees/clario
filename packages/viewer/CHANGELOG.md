# @clario/viewer

## 0.2.0

### Minor Changes

- 2dbdb14: Add the canvas: a left-to-right layout of the chosen action where each callee sits in the column after its caller, node cards with state, solid, dashed and dotted calls, a packet that travels each step, and fit, zoom and pan. The step is kept in the address bar.
- 787a0fa: Add the timeline and the inspector: Previous, Play and Next, a tick for every step, 1x, 2x and 0.5x speed, and the J, K, arrow, Space and O keys. The inspector has Step and Path tabs, shows what each function received, what it calls and who calls it, and reads its code with Shiki through the host bridge.
- 20ef661: Add the viewer app shell and the host bridge it loads maps through.
- bc4c2ac: Add the feature tree: icons, curved action elbows, search with `/` and Ctrl/Cmd+K, a noise line, and the selected action kept in the address bar.

### Patch Changes

- Updated dependencies [20ef661]
  - @clario/host-bridge@0.2.0
