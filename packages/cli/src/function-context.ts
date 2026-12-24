import { FOLLOWED_EDGE_KINDS } from '@clario/core';
import { type CgraphDocument, type CgraphNode, chainOf } from '@clario/schema';
import { Failure } from './io.ts';
import { label, shortName } from './names.ts';
import { type Related, related, where } from './query.ts';

const MAX_MATCHES = 5;
const MAX_ITEMS = 10;

const isFunction = (node: CgraphNode): boolean =>
  node.kind !== 'external' && node.kind !== 'dynamic';

/** The function a query names, by id, package id or name. Several matches are never guessed at. */
export function lookUpFunction(
  doc: CgraphDocument,
  query: string,
  aliases: ReadonlyMap<string, string>,
): CgraphNode | undefined {
  const functions = doc.nodes.filter(isFunction);
  const id = aliases.get(query) ?? query;
  const exact = functions.find((node) => node.id === id);
  if (exact) return exact;

  const named = functions.filter(
    (node) => shortName(node.id) === query || node.name === query || node.id.endsWith(`/${query}`),
  );
  if (named.length < 2) return named[0];
  const listed = capped(
    named.map((node) => `  ${node.id}  ${where(node)}`),
    MAX_MATCHES,
  );
  throw new Failure(
    `"${query}" matches ${named.length} functions. Pick one by id:\n${listed.join('\n')}`,
  );
}

function capped(lines: readonly string[], limit = MAX_ITEMS): string[] {
  return lines.length > limit
    ? [...lines.slice(0, limit), `+${lines.length - limit} more`]
    : [...lines];
}

/** One line per function, however many call sites link the two. */
function neighbours(
  doc: CgraphDocument,
  node: CgraphNode,
  direction: 'callers' | 'callees',
  aliases: ReadonlyMap<string, string>,
): string[] {
  const nodes = new Map(doc.nodes.map((n) => [n.id, n]));
  const found = new Map<string, Related>();
  for (const item of related(doc, node, direction, aliases)) {
    if (!found.has(item.id)) found.set(item.id, item);
  }
  return [...found.values()].map((item) => {
    const other = nodes.get(item.id);
    const kind =
      item.kind === 'call' || item.kind === 'new'
        ? ''
        : ` [${[item.kind, item.via].filter(Boolean).join(' ')}]`;
    const place =
      direction === 'callers' && item.at ? `${other?.module}:${item.at[0]}` : where(other);
    const shown = other?.kind === 'external' || other?.kind === 'dynamic' ? '' : ` (${place})`;
    return `- ${label(other, item.id)}${kind}${shown}`;
  });
}

/** For each entry point that gets to the function, the shortest way there. */
function reachedFrom(
  doc: CgraphDocument,
  node: CgraphNode,
  aliases: ReadonlyMap<string, string>,
): string[] {
  const callers = new Map<string, string[]>();
  const calledByPackage = new Set<string>();
  for (const edge of doc.edges) {
    const target = aliases.get(edge.to);
    if (target) calledByPackage.add(target);
    if (!FOLLOWED_EDGE_KINDS.has(edge.kind)) continue;
    const to = target ?? edge.to;
    const list = callers.get(to);
    if (list) list.push(edge.from);
    else callers.set(to, [edge.from]);
  }

  const towards = new Map<string, string | undefined>([[node.id, undefined]]);
  for (const queue = [node.id], seen = towards; queue.length > 0; ) {
    const id = queue.shift() as string;
    for (const from of callers.get(id) ?? []) {
      if (seen.has(from)) continue;
      seen.set(from, id);
      queue.push(from);
    }
  }

  const edges = new Map(doc.edges.map((edge) => [edge.id, edge]));
  return (
    doc.actions
      // The scan takes an export for an entry when nothing calls it, and can't see package calls.
      .filter(
        (action) => !(action.trigger.detector === 'fallback' && calledByPackage.has(action.entry)),
      )
      .flatMap((action) => {
        const start = chainOf(action, edges).find((id) => towards.has(id));
        if (start === undefined) return [];
        const chain: string[] = [];
        for (let id: string | undefined = start; id; id = towards.get(id)) {
          chain.push(shortName(id));
        }
        return [`- ${action.name}: ${chain.join(' -> ')}`];
      })
  );
}

export function functionDigest(
  doc: CgraphDocument,
  node: CgraphNode,
  aliases: ReadonlyMap<string, string>,
): string {
  const callers = neighbours(doc, node, 'callers', aliases);
  const callees = neighbours(doc, node, 'callees', aliases);
  const reached = reachedFrom(doc, node, aliases);
  const lines = [
    `# ${shortName(node.id)}`,
    `Function at ${where(node)}`,
    '',
    ...(callers.length > 0 ? ['Callers', ...capped(callers), ''] : ['No callers']),
    ...(callees.length > 0 ? ['Calls', ...capped(callees), ''] : ['Calls nothing', '']),
    ...(reached.length > 0
      ? ['Reached from', ...capped(reached)]
      : ['not reached from any detected entry point']),
  ];
  return `${lines.join('\n')}\n`;
}
