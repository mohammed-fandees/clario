import type { CgraphNode } from '@clario/schema';

export const shortName = (id: string): string => id.slice(id.indexOf('#') + 1);

export const label = (node: CgraphNode | undefined, id: string): string => {
  if (node?.kind === 'external') return `${node.module.replace(/^pkg:/, '')} ${node.name}`;
  return shortName(id);
};
