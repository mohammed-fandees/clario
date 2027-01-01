import { type ChangedSpan, type ImpactResult, impact, isUncalledExport } from '@clario/core';
import { type CgraphAction, type CgraphDocument, chainOf } from '@clario/schema';

type Compared = Pick<CgraphDocument, 'actions' | 'edges' | 'nodes'>;

export interface PathChanges {
  /** Actions that are new, or that another function answers or runs in front of. */
  changed: string[];
  /** Actions of the base that are gone. */
  removed: CgraphAction[];
  /** An action of the base to what it is now, when it still is. */
  now: ReadonlyMap<string, string>;
}

/** What an action answers to, which stays when its function is renamed; undefined for a click. */
function addressOf({ trigger }: CgraphAction): string | undefined {
  const { kind, method, path, command, event } = trigger;
  return path === undefined && command === undefined && !(kind === 'event' && event)
    ? undefined
    : JSON.stringify([kind, method, path, command, event]);
}

const moduleOf = (id: string): string => id.slice(0, id.indexOf('#'));

/**
 * The actions of a project against those it had at the base. An action is the same one when it
 * answers the same address; two apps can share an address, so the closest function goes first.
 */
export function comparePaths(base: Compared, doc: Compared): PathChanges {
  const now = new Map<string, string>();
  const left = new Set(doc.actions);
  const pair = (isSame: (a: CgraphAction, b: CgraphAction) => boolean): void => {
    for (const action of base.actions) {
      if (now.has(action.id)) continue;
      for (const other of left) {
        if (!isSame(action, other)) continue;
        now.set(action.id, other.id);
        left.delete(other);
        break;
      }
    }
  };
  const isSameAddress = (a: CgraphAction, b: CgraphAction) => addressOf(a) === addressOf(b);
  pair((a, b) => isSameAddress(a, b) && a.entry === b.entry);
  pair(
    (a, b) =>
      addressOf(a) !== undefined && isSameAddress(a, b) && moduleOf(a.entry) === moduleOf(b.entry),
  );
  pair((a, b) =>
    addressOf(a) === undefined
      ? isSameAddress(a, b) && a.trigger.kind === b.trigger.kind && a.name === b.name
      : isSameAddress(a, b),
  );

  // An export is an action while nothing calls it, and a file while nothing imports it. With the
  // function still there, such an action coming or going says something of its callers only.
  const isOwn = (action: CgraphAction, other: Compared): boolean => {
    const isAddressed = !isUncalledExport(action) && addressOf(action) !== undefined;
    return isAddressed || !other.nodes.some((node) => node.id === action.entry);
  };

  const chains = (source: Compared) => {
    const edges = new Map(source.edges.map((edge) => [edge.id, edge]));
    const actions = new Map(source.actions.map((action) => [action.id, action]));
    return (id: string) => chainOf(actions.get(id) as CgraphAction, edges).join('\n');
  };
  const [was, is] = [chains(base), chains(doc)];
  const rewired = [...now].flatMap(([old, current]) => (was(old) === is(current) ? [] : [current]));
  const added = [...left].filter((action) => isOwn(action, base)).map((action) => action.id);
  return {
    changed: [...rewired, ...added].sort(),
    removed: base.actions.filter((action) => !now.has(action.id) && isOwn(action, doc)),
    now,
  };
}

/** What changed: lines written, by where they are now, and lines taken out, by where they were. */
export interface Edits {
  written: readonly ChangedSpan[];
  /** With deleted files whole. */
  removed: readonly ChangedSpan[];
  /** Functions that read a top-level value that changed, now and at the base. */
  readers: readonly string[];
  formerReaders: readonly string[];
}

export interface Touched extends ImpactResult {
  /** Changed functions of the base that are gone. */
  gone: string[];
  removed: CgraphAction[];
  /** Whether the way some action is set up differs from the base. */
  isRewired: boolean;
}

/**
 * What a change touches, by the map and by the one of the base. The map alone cannot tell about
 * code that is gone: a route taken out, a middleware no longer in front of one, a deleted file.
 */
export function touchedBy(doc: CgraphDocument, base: CgraphDocument, edits: Edits): Touched {
  const { changed, removed, now } = comparePaths(base, doc);
  const former = impact(base, edits.removed, edits.formerReaders);
  const known = new Set(doc.nodes.map((node) => node.id));
  const result = impact(doc, edits.written, [
    ...edits.readers,
    ...former.changed.filter((id) => known.has(id)),
  ]);
  const hit = new Set([
    ...result.actions,
    ...changed,
    ...former.actions.flatMap((id) => now.get(id) ?? []),
  ]);
  const actions = doc.actions.filter((action) => hit.has(action.id));
  return {
    ...result,
    actions: actions.map((action) => action.id).sort(),
    features: [...new Set(actions.map((action) => action.feature))].sort(),
    gone: former.changed.filter((id) => !known.has(id) && !id.endsWith('#<module>')),
    removed,
    isRewired: changed.length > 0 || removed.length > 0,
  };
}
