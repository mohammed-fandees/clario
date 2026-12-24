import type {
  CallSite,
  Claim,
  DetectedEntry,
  EdgeDraft,
  Graph,
  Plugin,
  ValueRef,
} from '@clario/core';
import { edgeBehavior } from '@clario/schema';
import { componentOf, propsOf } from '../facts/components.ts';
import { creatingCall, settle } from '../facts/values.ts';

const MOUNTS = new Set([
  'pkg:react-dom#render',
  'pkg:react-dom#hydrate',
  'pkg:react-dom#hydrateRoot',
]);
const ROOT = 'pkg:react-dom#createRoot';
const CALLBACK = 'pkg:react#useCallback';
/** React runs what these are given back, to clean up: `useEffect(() => () => stop())`. */
const EFFECTS = new Set([
  'pkg:react#useEffect',
  'pkg:react#useLayoutEffect',
  'pkg:react#useInsertionEffect',
]);
const HOOK = /^use[A-Z]/;
const EVENT_PROP = /^on[A-Z]/;

/**
 * React: where an app is mounted, components behind `memo`, `forwardRef` and `lazy`, functions
 * kept by `useCallback`, and what a user's click or submit sets off.
 */
export const react: Plugin = {
  id: 'react',
  packages: ['react', 'react-dom'],
  link({ calls }) {
    const edges: EdgeDraft[] = [];
    const used = new Set<CallSite>();
    const run = (
      site: CallSite,
      ref: ValueRef | undefined,
      kind: 'call' | 'invokes',
      confidence: EdgeDraft['confidence'],
    ): void => {
      const kept = keptBy(ref);
      if (!kept) return;
      used.add(kept.site);
      edges.push({ from: site.owner, to: kept.node, kind, at: site.at, confidence });
    };

    for (const site of calls) {
      if (!site.element) {
        const effect = settle(site.args[0]);
        if (EFFECTS.has(site.target ?? '') && effect?.kind === 'function' && effect.returns) {
          edges.push({
            from: effect.node,
            to: effect.returns,
            kind: 'invokes',
            at: site.at,
            confidence: 'likely',
          });
        }
        run(site, site.callable, 'call', 'certain');
        const intoProject = site.target !== undefined && !site.target.startsWith('pkg:');
        for (const arg of site.args) run(site, arg, 'invokes', intoProject ? 'guess' : 'likely');
        continue;
      }
      const component = componentOf(site.callable);
      if (component !== undefined) {
        edges.push({
          from: site.owner,
          to: component,
          kind: 'renders',
          at: site.at,
          ...(site.written ? { args: site.written } : {}),
          confidence: 'certain',
        });
      }
      for (const ref of Object.values(propsOf(site))) run(site, ref, 'invokes', 'likely');
    }
    // `useCallback(fn)` runs nothing by itself. The general guess stays for one nobody is seen
    // using, and for one made in a hook, which may return it to code that can't be told.
    const claims: Claim[] = [...used]
      .filter((site) => !HOOK.test(ownerName(site.owner)))
      .map((site) => ({ site, argument: 0 }));
    return { edges, claims };
  },
  boundaries({ graph }) {
    const components = graph.edges.flatMap((edge) =>
      edgeBehavior(edge.kind).args === 'by-name' ? [edge.to] : [],
    );
    const hooks = graph.nodes.flatMap((node) =>
      node.kind === 'function' && HOOK.test(node.name) ? [node.id] : [],
    );
    return [...components, ...hooks];
  },
  detect({ graph, calls }) {
    const nodeIds = new Set(graph.nodes.map((node) => node.id));
    const entries: DetectedEntry[] = [];
    for (const site of calls) {
      if (!mounts(site) || !nodeIds.has(site.owner)) continue;
      entries.push({
        node: site.owner,
        name: 'App start',
        trigger: { kind: 'ui', detector: 'react' },
      });
    }

    const labelOf = labels(graph);
    const seen = new Set<string>();
    for (const site of calls) {
      if (!site.element) continue;
      for (const { prop, node } of handlersOf(site)) {
        const does = seen.has(node) ? undefined : labelOf(node);
        if (does === undefined) continue;
        seen.add(node);
        const event = eventName(prop);
        entries.push({
          node,
          name: `${ownerName(site.owner)} · ${event}: ${does}`,
          trigger: { kind: 'ui', detector: 'react', event },
        });
      }
    }
    return entries;
  },
};

const mounts = (site: CallSite): boolean =>
  (site.target !== undefined && MOUNTS.has(site.target)) ||
  (site.method === 'render' && creatingCall(site.receiver)?.target === ROOT);

/** The function `useCallback` was given, when that is where a value comes from. */
function keptBy(ref: ValueRef | undefined): { node: string; site: CallSite } | undefined {
  const site = creatingCall(ref);
  if (site?.target !== CALLBACK) return undefined;
  const fn = settle(site.args[0]);
  return fn?.kind === 'function' ? { node: fn.node, site } : undefined;
}

/** The functions an element is given for its events. */
function handlersOf(site: CallSite): { prop: string; node: string }[] {
  const direct = (site.handed ?? []).flatMap(({ prop, node }) =>
    prop !== undefined && EVENT_PROP.test(prop) ? [{ prop, node }] : [],
  );
  const kept = Object.entries(propsOf(site)).flatMap(([prop, ref]) => {
    const node = EVENT_PROP.test(prop) ? keptBy(ref)?.node : undefined;
    return node === undefined ? [] : [{ prop, node }];
  });
  return [...direct, ...kept];
}

/** `onOpenChange` is `open change`. */
const eventName = (prop: string): string =>
  prop
    .slice(2)
    .replace(/(?<=[a-z0-9])(?=[A-Z])/g, ' ')
    .toLowerCase();

/** The component around the code: `Page` for `Page.items.map()$0`. */
const ownerName = (owner: string): string =>
  owner.slice(owner.indexOf('#') + 1).split(/[.(]/, 1)[0] ?? owner;

/**
 * What a handler does, in a word: its own name, or the first thing it calls. Undefined when it
 * calls nothing of the project or of a library, as `() => setOpen(true)`: that is a detail of the
 * component, not something a user does.
 */
function labels(graph: Graph): (node: string) => string | undefined {
  const nodes = new Map(graph.nodes.map((node) => [node.id, node]));
  const calls = new Map<string, string>();
  for (const edge of graph.edges) {
    const target = nodes.get(edge.to);
    if (edgeBehavior(edge.kind).follow !== 'always' || !target || target.kind === 'dynamic')
      continue;
    if (/^pkg:react(?:-dom)?$/.test(target.module)) continue;
    // Code inside a handler, such as the callback of a transition, is part of what it does.
    if (edge.to.startsWith(`${edge.from}.`)) continue;
    for (let id = edge.from; ; id = id.slice(0, id.lastIndexOf('.'))) {
      if (nodes.has(id) && !calls.has(id)) calls.set(id, target.name);
      if (id.lastIndexOf('.') <= id.indexOf('#')) break;
    }
  }
  return (id) => {
    const does = calls.get(id);
    if (does === undefined) return undefined;
    const own = lastName(nodes.get(id)?.name ?? '');
    return /^[A-Za-z_]\w*$/.test(own) ? own : lastName(does).replace(/\$\d+$/, '');
  };
}

const lastName = (path: string): string => path.slice(path.lastIndexOf('.') + 1);
