import type { CgraphDocument } from '@clario/schema';
import loginText from '../../../schema/tests/fixtures/login.cgraph?raw';

/** The canonical `.cgraph` from @clario/schema, as parsed JSON. */
export const loginGraph = (): CgraphDocument => JSON.parse(loginText) as CgraphDocument;

export const emptyGraph = (): CgraphDocument => ({
  ...loginGraph(),
  stats: { modules: 0, nodes: 0, edges: 0, actions: 0, features: 0 },
  features: [],
  actions: [],
  modules: [],
  nodes: [],
  edges: [],
});
