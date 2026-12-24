import type { CgraphIssue } from './issues.ts';
import type { Path } from './path.ts';
import type { CgraphDocument } from './schema.ts';
import { sha1Hex } from './sha1.ts';

const MIN_ID_HEX = 4;

/** What the id of an edge is made from: its ends, kind and call site. */
const edgeKey = (edge: CgraphDocument['edges'][number]): string =>
  `${edge.from}|${edge.to}|${edge.kind}|${edge.at ? `${edge.at[0]}:${edge.at[1]}` : ''}`;

/** Module ids that refer to something outside the scanned project. */
const EXTERNAL_MODULE_PREFIXES = ['pkg:', 'unresolved:'] as const;

const STAT_SECTIONS = ['actions', 'edges', 'features', 'modules', 'nodes'] as const;

/**
 * Checks what JSON Schema cannot: that ids are unique and every cross-reference
 * (edge endpoints, modules, actions, features, steps) points at something that exists.
 */
export function findReferenceIssues(doc: CgraphDocument): CgraphIssue[] {
  const issues: CgraphIssue[] = [];
  const add = (path: string, message: string) => issues.push({ kind: 'reference', path, message });

  const indexById = <T extends { id: string }>(items: T[], section: string) => {
    const byId = new Map<string, T>();
    items.forEach((item, i) => {
      if (byId.has(item.id)) add(`/${section}/${i}/id`, `duplicates id "${item.id}"`);
      else byId.set(item.id, item);
    });
    return byId;
  };

  const nodes = indexById(doc.nodes, 'nodes');
  const edges = indexById(doc.edges, 'edges');
  const modules = indexById(doc.modules, 'modules');
  const actions = indexById(doc.actions, 'actions');
  const features = indexById(doc.features, 'features');
  indexById(doc.views ?? [], 'views');

  const checkNode = (path: string, id: string) => {
    if (!nodes.has(id)) add(path, `points to unknown node "${id}"`);
  };
  const checkModule = (path: string, id: string) => {
    const external = EXTERNAL_MODULE_PREFIXES.some((prefix) => id.startsWith(prefix));
    if (!external && !modules.has(id)) add(path, `points to unknown module "${id}"`);
  };

  for (const [m, module] of doc.modules.entries()) {
    for (const [i, imp] of module.imports.entries()) {
      checkModule(`/modules/${m}/imports/${i}/from`, imp.from);
    }
  }

  for (const [n, node] of doc.nodes.entries()) checkModule(`/nodes/${n}/module`, node.module);

  for (const [n, node] of doc.nodes.entries()) {
    const [startLine = 0, startCol = 0, endLine = 0, endCol = 0] = node.span ?? [];
    if (node.span && (endLine < startLine || (endLine === startLine && endCol < startCol))) {
      add(
        `/nodes/${n}/span`,
        `ends at ${endLine}:${endCol}, before it starts at ${startLine}:${startCol}`,
      );
    }
  }

  for (const [e, edge] of doc.edges.entries()) {
    checkNode(`/edges/${e}/from`, edge.from);
    checkNode(`/edges/${e}/to`, edge.to);
    // An edge that points nowhere or repeats an id is reported already; its id would repeat the fault.
    if (!nodes.has(edge.from) || !nodes.has(edge.to) || edges.get(edge.id) !== edge) continue;
    const hash = sha1Hex(edgeKey(edge));
    const wanted = edge.id.startsWith('e:') ? edge.id.slice(2) : '';
    if (wanted.length < MIN_ID_HEX || !hash.startsWith(wanted)) {
      add(
        `/edges/${e}/id`,
        `is "${edge.id}", but an edge id is "e:" plus the start of the sha1 of from|to|kind|at`,
      );
    }
  }

  /** An action's or a view's nodes and steps. */
  const checkPath = (base: string, path: Path, kind: 'action' | 'view'): void => {
    const members = new Set(path.nodes);

    if (!nodes.has(path.entry)) add(`${base}/entry`, `points to unknown node "${path.entry}"`);
    else if (!members.has(path.entry)) {
      add(`${base}/entry`, `"${path.entry}" must be listed in the ${kind}'s nodes`);
    }

    for (const [i, id] of path.nodes.entries()) checkNode(`${base}/nodes/${i}`, id);

    for (const [s, step] of path.steps.entries()) {
      const at = `${base}/steps/${s}/edge`;
      const edge = edges.get(step.edge);
      if (!edge) {
        add(at, `points to unknown edge "${step.edge}"`);
        continue;
      }
      // Unknown endpoints are already reported on the edge itself.
      const outside = [edge.from, edge.to].find((id) => nodes.has(id) && !members.has(id));
      if (outside) add(at, `connects "${outside}", which is not in the ${kind}'s nodes`);
    }
  };

  for (const [v, view] of (doc.views ?? []).entries()) checkPath(`/views/${v}`, view, 'view');

  for (const [a, action] of doc.actions.entries()) {
    const base = `/actions/${a}`;
    checkPath(base, action, 'action');
    for (const [i, id] of (action.also ?? []).entries()) {
      if (!nodes.has(id)) checkNode(`${base}/also/${i}`, id);
      else if (!action.nodes.includes(id)) {
        add(`${base}/also/${i}`, `"${id}" must be listed in the action's nodes`);
      }
    }

    const feature = features.get(action.feature);
    if (!feature) {
      add(`${base}/feature`, `points to unknown feature "${action.feature}"`);
    } else if (!feature.actions.includes(action.id)) {
      const lister = doc.features.find((f) => f.actions.includes(action.id));
      add(
        `${base}/feature`,
        lister
          ? `is "${action.feature}", but feature "${lister.id}" lists this action`
          : `is "${action.feature}", but that feature does not list this action`,
      );
    }
  }

  for (const [f, feature] of doc.features.entries()) {
    for (const [i, id] of feature.actions.entries()) {
      const path = `/features/${f}/actions/${i}`;
      const action = actions.get(id);
      if (!action) {
        add(path, `points to unknown action "${id}"`);
        continue;
      }
      // When the action's own feature does not list it, the action side already reported it.
      const owner = features.get(action.feature);
      if (action.feature !== feature.id && owner?.actions.includes(id)) {
        add(path, `lists "${id}", which belongs to "${action.feature}"`);
      }
    }
  }

  for (const section of STAT_SECTIONS) {
    const actual = doc[section].length;
    const declared = doc.stats[section];
    if (declared !== actual) {
      add(`/stats/${section}`, `is ${declared}, but there are ${actual} ${section}`);
    }
  }

  return issues;
}
