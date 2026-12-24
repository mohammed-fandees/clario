import type { CgraphAction, CgraphNode } from '@clario/schema';

export interface NodeLabel {
  /** The node's own name: `login`, not `AuthService.login`. */
  name: string;
  /** Where it lives: its class, package or file. */
  owner: string;
}

const EXTERNAL_PREFIX = /^(pkg|unresolved):/;
/** A function written with no name inside another: what `asyncHandler` returns is `asyncHandler.fn$0`. */
const UNNAMED = /^fn\$\d+(?:~\d+)?$/;

function unnamedIn(node: CgraphNode): string {
  const path = node.id.slice(node.id.indexOf('#') + 1);
  const around = path.replace(/(?:\.?fn\$\d+(?:~\d+)?)+$/, '').replace(/\$\d+(?:~\d+)?$/, '');
  if (!around) return 'unnamed function';
  return `${around.includes('(') ? around : around.split('.').at(-1)} › fn`;
}

/** An entry is named after its action; every other node by itself, with its owner beside it. */
export function nodeLabel(node: CgraphNode, entryOf?: CgraphAction): NodeLabel {
  if (entryOf?.entry === node.id) return { name: entryOf.name, owner: node.module };

  if (EXTERNAL_PREFIX.test(node.module)) {
    return { name: node.name, owner: node.module.replace(EXTERNAL_PREFIX, '') };
  }

  if (node.kind === 'method') {
    const path = node.id.slice(node.id.indexOf('#') + 1);
    const dot = path.lastIndexOf('.');
    if (dot > 0) return { name: node.name, owner: path.slice(0, dot) };
  }

  if (UNNAMED.test(node.name)) return { name: unnamedIn(node), owner: node.module };
  return { name: node.name.replace(/\$\d+$/, ''), owner: node.module };
}

/** The name a reader would say: `AuthService.login` for a method, `login` for a function. */
export function qualifiedName(node: CgraphNode): string {
  if (node.kind === 'dynamic') return 'Unknown call';
  // `items.map()$0` is the first function given to `items.map()`; it has no name of its own.
  if (node.kind === 'callback' && /\$\d+$/.test(node.name)) {
    return `callback of ${node.name.replace(/(?:\(\))?\$\d+$/, '')}`;
  }
  const { name, owner } = nodeLabel(node);
  return node.kind === 'method' ? `${owner}.${name}` : name;
}
