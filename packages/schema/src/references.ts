import type { CgraphIssue } from './issues.ts';
import type { CgraphDocument } from './schema.ts';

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

  for (const [e, edge] of doc.edges.entries()) {
    checkNode(`/edges/${e}/from`, edge.from);
    checkNode(`/edges/${e}/to`, edge.to);
  }

  for (const [a, action] of doc.actions.entries()) {
    const base = `/actions/${a}`;
    const members = new Set(action.nodes);

    if (!nodes.has(action.entry)) add(`${base}/entry`, `points to unknown node "${action.entry}"`);
    else if (!members.has(action.entry)) {
      add(`${base}/entry`, `"${action.entry}" must be listed in the action's nodes`);
    }

    for (const [i, id] of action.nodes.entries()) checkNode(`${base}/nodes/${i}`, id);

    for (const [s, step] of action.steps.entries()) {
      const path = `${base}/steps/${s}/edge`;
      const edge = edges.get(step.edge);
      if (!edge) {
        add(path, `points to unknown edge "${step.edge}"`);
        continue;
      }
      // Unknown endpoints are already reported on the edge itself.
      const outside = [edge.from, edge.to].find((id) => nodes.has(id) && !members.has(id));
      if (outside) add(path, `connects "${outside}", which is not in the action's nodes`);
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
