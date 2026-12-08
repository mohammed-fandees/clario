import { readdirSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { type CgraphDocument, parseCgraph } from '@clario/schema';
import { describe, expect, it } from 'vitest';
import { extractModule } from '../src/index.ts';

const projectRoot = fileURLToPath(new URL('../../../fixtures/js/express-auth/', import.meta.url));

const listFiles = (dir: string): string[] =>
  readdirSync(dir, { withFileTypes: true }).flatMap((entry) =>
    entry.isDirectory() ? listFiles(join(dir, entry.name)) : [join(dir, entry.name)],
  );

const modules = listFiles(projectRoot)
  .map((file) => ({
    path: relative(projectRoot, file).split('\\').join('/'),
    text: readFileSync(file, 'utf8'),
  }))
  .sort((a, b) => (a.path < b.path ? -1 : 1))
  .map(extractModule);

const allIds = modules.flatMap((module) => module.nodes.map((node) => node.id));

describe('express-auth fixture project', () => {
  it('finds every function, method and route handler', () => {
    expect(allIds).toEqual([
      'src/lib/logger.js#log',
      'src/lib/token.js#signToken',
      'src/lib/token.js#verifyToken',
      'src/middleware/session.js#requireUser',
      'src/repo/users.js#findByEmail',
      "src/routes/auth.js#router.post('/auth/login')$0",
      "src/routes/auth.js#router.post('/auth/logout')$0",
      'src/services/auth.js#AuthService.login',
      'src/services/auth.js#AuthService.logout',
    ]);
  });

  it('produces nodes that are valid in a .cgraph document', () => {
    const nodes = modules.flatMap((module) => module.nodes);
    const document: CgraphDocument = {
      format: 'cgraph',
      formatVersion: '1.0.0',
      generator: { name: 'clario', version: '0.0.0' },
      project: {
        name: 'express-auth',
        languages: ['javascript'],
        generatedAt: '2026-12-08T10:00:00Z',
      },
      stats: { modules: modules.length, nodes: nodes.length, edges: 0, actions: 0, features: 0 },
      features: [],
      actions: [],
      modules: modules.map((module) => ({
        id: module.path,
        language: 'javascript',
        hash: 'sha1:0',
        imports: [],
        exports: [],
      })),
      nodes,
      edges: [],
    };
    expect(parseCgraph(document)).toMatchObject({ ok: true });
  });
});
