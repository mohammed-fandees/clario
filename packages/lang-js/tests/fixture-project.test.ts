import { readdirSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { assembleGraph } from '@clario/core';
import { type CgraphDocument, parseCgraph } from '@clario/schema';
import { describe, expect, it } from 'vitest';
import { analyzeProject, extractModule, resolveModules } from '../src/index.ts';

const projectRoot = fileURLToPath(new URL('../../../fixtures/js/express-auth/', import.meta.url));

const listFiles = (dir: string): string[] =>
  readdirSync(dir, { withFileTypes: true }).flatMap((entry) =>
    entry.isDirectory() ? listFiles(join(dir, entry.name)) : [join(dir, entry.name)],
  );

const modules = listFiles(projectRoot)
  .filter((file) => file.endsWith('.js'))
  .map((file) => ({
    path: relative(projectRoot, file).split('\\').join('/'),
    text: readFileSync(file, 'utf8'),
  }))
  .sort((a, b) => (a.path < b.path ? -1 : 1))
  .map(extractModule);

const links = resolveModules({ root: projectRoot, files: modules.map((module) => module.path) });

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

  it('links every module to what it imports and lists what it exports', () => {
    expect(links.map(({ id, imports, exports }) => ({ id, imports, exports }))).toEqual([
      { id: 'src/lib/logger.js', imports: [], exports: ['log'] },
      {
        id: 'src/lib/token.js',
        imports: [{ from: 'pkg:jsonwebtoken', names: ['default'], kind: 'esm' }],
        exports: ['signToken', 'verifyToken'],
      },
      {
        id: 'src/middleware/session.js',
        imports: [{ from: 'src/lib/token.js', names: ['verifyToken'], kind: 'esm' }],
        exports: ['requireUser'],
      },
      { id: 'src/repo/users.js', imports: [], exports: ['findByEmail'] },
      {
        id: 'src/routes/auth.js',
        imports: [
          { from: 'pkg:express', names: ['Router'], kind: 'esm' },
          { from: 'src/middleware/session.js', names: ['requireUser'], kind: 'esm' },
          { from: 'src/services/auth.js', names: ['AuthService'], kind: 'esm' },
        ],
        exports: ['router'],
      },
      {
        id: 'src/services/auth.js',
        imports: [
          { from: 'pkg:bcrypt', names: ['default'], kind: 'esm' },
          { from: 'src/lib/logger.js', names: ['log'], kind: 'esm' },
          { from: 'src/lib/token.js', names: ['signToken'], kind: 'esm' },
          { from: 'src/repo/users.js', names: ['findByEmail'], kind: 'esm' },
        ],
        exports: ['AuthService'],
      },
    ]);
  });

  it('links the login route through the service to its helpers and packages', () => {
    const graph = assembleGraph(
      analyzeProject({ root: projectRoot, files: modules.map((module) => module.path) }),
    );
    const fromLogin = (from: string) =>
      graph.edges
        .filter((edge) => edge.from === from)
        .map(({ to, kind, confidence, await: awaited }) => ({ to, kind, confidence, awaited }));

    expect(fromLogin("src/routes/auth.js#router.post('/auth/login')$0")).toEqual([
      {
        to: 'src/services/auth.js#AuthService.login',
        kind: 'call',
        confidence: 'likely',
        awaited: true,
      },
    ]);
    expect(fromLogin('src/services/auth.js#AuthService.login')).toEqual([
      { to: 'src/repo/users.js#findByEmail', kind: 'call', confidence: 'certain', awaited: true },
      { to: 'pkg:bcrypt#compare', kind: 'call', confidence: 'certain', awaited: true },
      { to: 'src/lib/logger.js#log', kind: 'call', confidence: 'certain', awaited: undefined },
      { to: 'src/lib/token.js#signToken', kind: 'call', confidence: 'certain', awaited: undefined },
    ]);
  });

  it('produces a whole graph that is valid as a .cgraph document', () => {
    const graph = assembleGraph(
      analyzeProject({ root: projectRoot, files: modules.map((module) => module.path) }),
    );
    const document: CgraphDocument = {
      format: 'cgraph',
      formatVersion: '1.0.0',
      generator: { name: 'clario', version: '0.0.0' },
      project: {
        name: 'express-auth',
        languages: ['javascript'],
        generatedAt: '2026-12-08T10:00:00Z',
      },
      stats: {
        modules: graph.modules.length,
        nodes: graph.nodes.length,
        edges: graph.edges.length,
        actions: 0,
        features: 0,
      },
      features: [],
      actions: [],
      modules: graph.modules.map((module) => ({ ...module, hash: 'sha1:0' })),
      nodes: graph.nodes,
      edges: graph.edges,
    };
    expect(parseCgraph(document)).toMatchObject({ ok: true });
  });
});
