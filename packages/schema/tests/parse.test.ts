import { describe, expect, expectTypeOf, it } from 'vitest';
import {
  CGRAPH_FORMAT,
  CGRAPH_FORMAT_VERSION,
  type CgraphDocument,
  type CgraphEdge,
  type CgraphIssue,
  parseCgraph,
} from '../src/index.ts';
import { edgeId, emptyDocument, type LooseDocument, loadFixture } from './helpers.ts';

const issuesOf = (input: unknown): CgraphIssue[] => {
  const result = parseCgraph(input);
  return result.ok ? [] : result.issues;
};

const withChange = (change: (doc: LooseDocument) => void): LooseDocument => {
  const doc = loadFixture();
  change(doc);
  return doc;
};

describe('format constants', () => {
  it('names the format and its current version', () => {
    expect(CGRAPH_FORMAT).toBe('cgraph');
    expect(CGRAPH_FORMAT_VERSION).toMatch(/^1\.\d+\.\d+$/);
  });
});

describe('parseCgraph — valid documents', () => {
  it('accepts a complete, consistent document', () => {
    const result = parseCgraph(loadFixture());
    expect(result).toMatchObject({ ok: true, compatibility: 'exact' });
    if (result.ok) {
      expect(result.document.actions[0]?.entry).toBe(
        "src/routes/auth.js#router.post('/auth/login')$0",
      );
    }
  });

  it('accepts an empty project', () => {
    expect(parseCgraph(emptyDocument())).toMatchObject({ ok: true });
  });

  it('accepts x- extension fields at any object level', () => {
    const doc = withChange((d) => {
      d['x-ci'] = { run: 42 };
      d.nodes[1]['x-owner'] = 'team-auth';
      d.project['x-monorepo'] = true;
    });
    expect(issuesOf(doc)).toEqual([]);
  });

  it('accepts a feature icon from the known set', () => {
    const doc = withChange((d) => {
      d.features[0].icon = 'lock';
    });
    expect(issuesOf(doc)).toEqual([]);
  });

  it('accepts the workspace packages a project lists, and a project that lists none', () => {
    expect(loadFixture().project.packages).toEqual([{ name: 'shop-api', folder: '.' }]);
    const without = withChange((d) => {
      delete d.project.packages;
    });
    expect(issuesOf(without)).toEqual([]);
  });

  it('accepts namespaced custom tags', () => {
    const doc = withChange((d) => {
      d.nodes[1].tags = ['utility', 'x-team:payments'];
    });
    expect(issuesOf(doc)).toEqual([]);
  });
});

describe('parseCgraph — structure', () => {
  it('rejects input that is not an object', () => {
    expect(issuesOf(null)).toEqual([
      { kind: 'schema', path: '', message: 'must be a .cgraph object' },
    ]);
    expect(issuesOf([])).toEqual([
      { kind: 'schema', path: '', message: 'must be a .cgraph object' },
    ]);
  });

  it.each(['format', 'formatVersion', 'generator', 'project', 'stats', 'nodes', 'edges'])(
    'reports a missing top-level "%s" at its own path',
    (field) => {
      const doc = withChange((d) => {
        delete d[field];
      });
      expect(issuesOf(doc)).toContainEqual({
        kind: field === 'formatVersion' ? 'version' : 'schema',
        path: `/${field}`,
        message: 'is required',
      });
    },
  );

  it('reports missing nested fields with their full path', () => {
    const doc = withChange((d) => {
      delete d.nodes[2].span;
      delete d.edges[0].confidence;
    });
    expect(issuesOf(doc)).toEqual([
      { kind: 'schema', path: '/edges/0/confidence', message: 'is required' },
      { kind: 'schema', path: '/nodes/2/span', message: 'is required' },
    ]);
  });

  it('allows span to be omitted only for external and dynamic nodes', () => {
    const doc = withChange((d) => {
      d.nodes[0].kind = 'dynamic';
    });
    expect(issuesOf(doc)).toEqual([]);
  });

  it('rejects a different format name', () => {
    const doc = withChange((d) => {
      d.format = 'veyn';
    });
    expect(issuesOf(doc)).toEqual([
      { kind: 'schema', path: '/format', message: 'must be "cgraph"' },
    ]);
  });

  it('rejects unknown properties that are not x- extensions', () => {
    const doc = withChange((d) => {
      d.nodes[1].colour = 'amber';
    });
    expect(issuesOf(doc)).toEqual([
      { kind: 'schema', path: '/nodes/1/colour', message: 'is not allowed' },
    ]);
  });

  it('rejects unknown enum values and lists the allowed ones', () => {
    const doc = withChange((d) => {
      d.edges[0].kind = 'teleport';
    });
    expect(issuesOf(doc)).toEqual([
      {
        kind: 'schema',
        path: '/edges/0/kind',
        message: 'must be one of: call, new, passes, invokes, then, event, next, renders, dynamic',
      },
    ]);
  });

  it('rejects a feature icon outside the known set', () => {
    const doc = withChange((d) => {
      d.features[0].icon = 'rocket';
    });
    expect(issuesOf(doc)).toEqual([
      {
        kind: 'schema',
        path: '/features/0/icon',
        message:
          'must be one of: lock, user, database, api, clock, flow, chart, card, mail, file, search, terminal, settings, window, folder',
      },
    ]);
  });

  it('rejects package folders that leave the project or hold a path from one machine', () => {
    for (const folder of [
      '',
      '/srv/app',
      '../other',
      'packages/../..',
      'C:/work',
      'packages\\app',
      './app',
    ]) {
      const doc = withChange((d) => {
        d.project.packages = [{ name: 'x', folder }];
      });
      expect(issuesOf(doc).map((issue) => issue.path)).toEqual(['/project/packages/0/folder']);
    }
  });

  it('rejects tags outside the known set and the x-namespace:tag form', () => {
    const doc = withChange((d) => {
      d.nodes[1].tags = ['helper'];
    });
    expect(issuesOf(doc)).toEqual([
      expect.objectContaining({ kind: 'schema', path: '/nodes/1/tags/0' }),
    ]);
  });

  it('requires spans to be four integers with 1-based lines', () => {
    const doc = withChange((d) => {
      d.nodes[1].span = [0, 0, 9, 1];
      d.nodes[2].span = [4, 0, 8];
      d.nodes[3].span = [7, 32, 11, 1, 99];
    });
    const paths = issuesOf(doc).map((issue) => issue.path);
    expect(paths).toContain('/nodes/1/span/0');
    expect(paths).toContain('/nodes/2/span');
    expect(paths).toContain('/nodes/3/span/4');
  });

  it('requires ISO date-times and prefixed ids', () => {
    const doc = withChange((d) => {
      d.project.generatedAt = 'yesterday';
      d.features[0].id = 'auth';
      d.edges[0].id = 'edge-1';
    });
    expect(issuesOf(doc).map((issue) => issue.path)).toEqual([
      '/edges/0/id',
      '/features/0/id',
      '/project/generatedAt',
    ]);
  });

  it('reports each problem once, sorted by path', () => {
    const doc = withChange((d) => {
      d.stats.nodes = -1;
      d.edges[1].confidence = 'maybe';
    });
    const paths = issuesOf(doc).map((issue) => issue.path);
    expect(paths).toEqual([...new Set(paths)].sort());
    expect(paths).toEqual(['/edges/1/confidence', '/stats/nodes']);
  });
});

describe('parseCgraph — versions', () => {
  it('rejects a malformed formatVersion', () => {
    const doc = withChange((d) => {
      d.formatVersion = 'v1';
    });
    expect(issuesOf(doc)).toEqual([
      { kind: 'version', path: '/formatVersion', message: 'must be a semantic version like 1.0.0' },
    ]);
  });

  it('rejects a different major version without further checks', () => {
    const doc = withChange((d) => {
      d.formatVersion = '2.0.0';
      d.edges[0].kind = 'teleport';
    });
    expect(issuesOf(doc)).toEqual([
      {
        kind: 'version',
        path: '/formatVersion',
        message: 'is 2.0.0, but this reader supports 1.x only',
      },
    ]);
  });

  it('reads a newer minor version leniently: unknown fields and enum values pass', () => {
    const doc = withChange((d) => {
      d.formatVersion = '1.7.0';
      const old = d.edges[0].id;
      d.edges[0].kind = 'teleport';
      d.edges[0].id = edgeId(d.edges[0]);
      for (const step of d.actions[0].steps) if (step.edge === old) step.edge = d.edges[0].id;
      d.nodes[1].colour = 'amber';
    });
    expect(parseCgraph(doc)).toMatchObject({ ok: true, compatibility: 'newer-minor' });
  });

  it('still enforces required fields when reading a newer minor version', () => {
    const doc = withChange((d) => {
      d.formatVersion = '1.7.0';
      delete d.nodes[1].module;
      delete d.nodes[2].span;
    });
    expect(issuesOf(doc)).toEqual([
      { kind: 'schema', path: '/nodes/1/module', message: 'is required' },
      { kind: 'schema', path: '/nodes/2/span', message: 'is required' },
    ]);
  });
});

describe('types', () => {
  it('exposes precise unions for enumerations', () => {
    expectTypeOf<CgraphEdge['kind']>().toEqualTypeOf<
      'call' | 'new' | 'passes' | 'invokes' | 'then' | 'event' | 'next' | 'renders' | 'dynamic'
    >();
    expectTypeOf<CgraphEdge['confidence']>().toEqualTypeOf<
      'certain' | 'likely' | 'guess' | 'unknown'
    >();
    expectTypeOf<CgraphDocument['format']>().toEqualTypeOf<'cgraph'>();
  });
});
