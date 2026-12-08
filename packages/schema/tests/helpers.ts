import { readFileSync } from 'node:fs';

const fixtureText = readFileSync(new URL('./fixtures/login.cgraph', import.meta.url), 'utf8');

// Loosely typed on purpose: tests mutate fixtures into invalid shapes.
// biome-ignore lint/suspicious/noExplicitAny: fixtures are deliberately broken in tests
export type LooseDocument = Record<string, any>;

export const loadFixture = (): LooseDocument => JSON.parse(fixtureText);

export const emptyDocument = (): LooseDocument => ({
  format: 'cgraph',
  formatVersion: '1.0.0',
  generator: { name: 'clario', version: '0.1.0' },
  project: { name: 'empty', languages: [], generatedAt: '2026-12-08T10:00:00Z' },
  stats: { modules: 0, nodes: 0, edges: 0, actions: 0, features: 0 },
  features: [],
  actions: [],
  modules: [],
  nodes: [],
  edges: [],
});
