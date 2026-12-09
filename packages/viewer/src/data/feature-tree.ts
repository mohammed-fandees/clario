import type { CgraphAction, CgraphFeature } from '@clario/schema';
import type { GraphIndex } from './graph.ts';

export interface ActionLeaf {
  action: CgraphAction;
  label: string;
  verb?: string;
}

export interface FeatureRow {
  feature: CgraphFeature;
  actions: ActionLeaf[];
}

function toLeaf(action: CgraphAction): ActionLeaf {
  const { method } = action.trigger;
  if (action.trigger.kind !== 'http' || !method) return { action, label: action.name };
  const prefix = `${method} `;
  const label = action.name.startsWith(prefix) ? action.name.slice(prefix.length) : action.name;
  return { action, label, verb: method };
}

const searchText = ({ action, label, verb }: ActionLeaf): string =>
  [
    label,
    verb,
    action.name,
    action.trigger.path,
    action.trigger.command,
    action.trigger.event,
    action.trigger.schedule,
  ]
    .filter(Boolean)
    .join(' ')
    .toLowerCase();

/**
 * Features with the actions that match `query`. A feature whose own name matches
 * keeps all its actions; one with nothing to show is dropped.
 */
export function buildFeatureTree(index: GraphIndex, query: string): FeatureRow[] {
  const needle = query.trim().toLowerCase();

  return index.document.features.flatMap((feature) => {
    const leaves = feature.actions.flatMap((id) => {
      const action = index.actionsById.get(id);
      return action ? [toLeaf(action)] : [];
    });
    const keep =
      !needle || feature.name.toLowerCase().includes(needle)
        ? leaves
        : leaves.filter((leaf) => searchText(leaf).includes(needle));
    return keep.length > 0 ? [{ feature, actions: keep }] : [];
  });
}

/** Names of functions Clario left out of paths as noise, each name once. */
export function hiddenNoise(index: GraphIndex): string[] {
  const names = index.document.nodes
    .filter((node) => node.tags?.includes('utility'))
    .map((node) => node.name);
  return [...new Set(names)];
}

/** The first `limit` noise names and how many more there are. */
export function noiseSummary(index: GraphIndex, limit = 5): { shown: string[]; more: number } {
  const names = hiddenNoise(index);
  return { shown: names.slice(0, limit), more: Math.max(0, names.length - limit) };
}
