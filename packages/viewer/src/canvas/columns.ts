interface Link {
  from: string;
  to: string;
}

/**
 * One column per call depth: a callee sits in the column right after its caller.
 * A node with callers at different depths takes the deepest, so every edge points
 * forward; an edge that closes a cycle is ignored.
 */
export function assignColumns(
  entry: string,
  nodeIds: readonly string[],
  edges: readonly Link[],
): Map<string, number> {
  const outgoing = new Map<string, string[]>();
  for (const { from, to } of edges) {
    const list = outgoing.get(from);
    if (list) list.push(to);
    else outgoing.set(from, [to]);
  }

  const forward = new Map<string, string[]>();
  const state = new Map<string, 'open' | 'done'>();
  const finished: string[] = [];

  const visit = (id: string) => {
    state.set(id, 'open');
    for (const next of outgoing.get(id) ?? []) {
      if (state.get(next) === 'open') continue;
      const list = forward.get(id);
      if (list) list.push(next);
      else forward.set(id, [next]);
      if (!state.has(next)) visit(next);
    }
    state.set(id, 'done');
    finished.push(id);
  };
  visit(entry);

  const columns = new Map<string, number>([[entry, 0]]);
  for (const id of finished.reverse()) {
    const column = columns.get(id) ?? 0;
    for (const next of forward.get(id) ?? []) {
      columns.set(next, Math.max(columns.get(next) ?? 0, column + 1));
    }
  }

  return new Map(nodeIds.map((id) => [id, columns.get(id) ?? 0]));
}
