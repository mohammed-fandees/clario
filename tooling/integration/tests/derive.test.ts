import { createHash } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { assembleGraph, type DeriveOptions, derive, impact, type PackageInfo } from '@clario/core';
import { runPlugins } from '@clario/detectors';
import { jsAdapter } from '@clario/lang-js';
import { type CgraphDocument, parseCgraph } from '@clario/schema';
import { describe, expect, it } from 'vitest';

const fixtures = fileURLToPath(new URL('../../../fixtures/js/', import.meta.url));

const listSources = (root: string, dir = root): string[] =>
  readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) return listSources(root, full);
    const path = relative(root, full).split('\\').join('/');
    return jsAdapter.extensions.some((ext) => path.endsWith(ext)) ? [path] : [];
  });

/** The whole pipeline up to emit: analyze, link, detect, derive, then assemble the document. */
const documentOf = (name: string, options?: DeriveOptions): CgraphDocument => {
  const root = join(fixtures, name);
  const packageJson = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8')) as PackageInfo;
  const files = listSources(root);
  const result = jsAdapter.analyze({ root, files });
  const { graph, entries } = runPlugins({
    graph: assembleGraph(result),
    calls: result.calls,
    packageJson,
  });
  const derived = derive({ graph, entries, ...(options ? { options } : {}) });

  return {
    format: 'cgraph',
    formatVersion: '1.3.0',
    generator: { name: 'clario', version: '0.0.0' },
    project: { name, languages: ['javascript'], generatedAt: '2026-12-08T10:00:00Z' },
    stats: {
      modules: graph.modules.length,
      nodes: derived.nodes.length,
      edges: derived.edges.length,
      actions: derived.actions.length,
      features: derived.features.length,
    },
    features: derived.features,
    actions: derived.actions,
    modules: graph.modules.map((module) => ({
      ...module,
      hash: `sha1:${createHash('sha1')
        .update(readFileSync(join(root, module.id)))
        .digest('hex')}`,
    })),
    nodes: derived.nodes,
    edges: derived.edges,
  };
};

const LOGIN = "src/routes/auth.js#router.post('/auth/login')$0";
const LOGOUT = "src/routes/auth.js#router.post('/auth/logout')$0";

describe('derive on fixtures/js/express-auth', () => {
  const doc = documentOf('express-auth');

  it('produces a document parseCgraph accepts', () => {
    const parsed = parseCgraph(doc);
    expect(parsed.ok ? [] : parsed.issues).toEqual([]);
  });

  it('groups both routes into one feature by their /auth prefix', () => {
    expect(doc.features).toEqual([
      {
        id: 'feat:auth',
        name: 'Auth',
        source: 'route-prefix',
        actions: ['act:POST /auth/login', 'act:POST /auth/logout'],
      },
    ]);
  });

  it('slices login through the service, the repo and its externals, in call order', () => {
    const login = doc.actions.find((a) => a.id === 'act:POST /auth/login');
    expect(login?.entry).toBe(LOGIN);
    expect(login?.nodes).toEqual([
      'pkg:bcrypt#compare',
      'pkg:jsonwebtoken#sign',
      'src/lib/token.js#signToken',
      'src/repo/users.js#findByEmail',
      LOGIN,
      'src/services/auth.js#AuthService.login',
    ]);
    const byId = new Map(doc.edges.map((e) => [e.id, e]));
    expect(
      login?.steps.map((step) => {
        const edge = byId.get(step.edge);
        return `${step.depth} ${edge?.from.split('#')[1]} -> ${edge?.to.split('#')[1]}`;
      }),
    ).toEqual([
      "1 router.post('/auth/login')$0 -> AuthService.login",
      '2 AuthService.login -> findByEmail',
      '2 AuthService.login -> compare',
      '2 AuthService.login -> signToken',
      '3 signToken -> sign',
    ]);
  });

  it('keeps the logger out of the slices but tags it as a utility', () => {
    const tags = (id: string) => doc.nodes.find((n) => n.id === id)?.tags;
    expect(tags('src/lib/logger.js#log')).toEqual(['utility']);
    expect(tags(LOGIN)).toEqual(['entry']);
    expect(doc.actions.flatMap((a) => a.nodes)).not.toContain('src/lib/logger.js#log');
  });

  it('lets a config rule rename and regroup the features', () => {
    const regrouped = documentOf('express-auth', {
      features: [{ name: 'Sessions', actions: ['POST /auth/logout'] }],
    });
    expect(regrouped.features.map((f) => `${f.id} ${f.source} ${f.actions.join()}`)).toEqual([
      'feat:auth route-prefix act:POST /auth/login',
      'feat:sessions config act:POST /auth/logout',
    ]);
    const parsed = parseCgraph(regrouped);
    expect(parsed.ok ? [] : parsed.issues).toEqual([]);
  });

  it('finds what a change to the token helper reaches', () => {
    const result = impact(doc, [{ file: 'src/lib/token.js', lines: [5, 5] }]);
    expect(result.changed).toEqual(['src/lib/token.js#signToken']);
    expect(result.actions).toEqual(['act:POST /auth/login']);
    expect(result.features).toEqual(['feat:auth']);
  });

  it('finds the actions behind a change to the hidden logger', () => {
    const result = impact(doc, [{ file: 'src/lib/logger.js', lines: [1, 3] }]);
    expect(result.actions).toEqual(['act:POST /auth/login']);
  });

  it('finds only the routes behind a middleware when it changes', () => {
    const result = impact(doc, [{ file: 'src/middleware/session.js', lines: [4, 4] }]);
    expect(result.actions).toEqual(['act:POST /auth/logout']);
    expect(result.unmapped).toEqual([]);
  });

  it('leaves logout alone when only the login path changes', () => {
    const result = impact(doc, [{ file: 'src/repo/users.js', lines: [5, 7] }]);
    expect(result.actions).toEqual(['act:POST /auth/login']);
    expect(result.actions).not.toContain('act:POST /auth/logout');
    expect(doc.actions.find((a) => a.entry === LOGOUT)).toBeDefined();
  });

  it('writes the same document twice', () => {
    expect(JSON.stringify(documentOf('express-auth'))).toBe(JSON.stringify(doc));
  });
});
