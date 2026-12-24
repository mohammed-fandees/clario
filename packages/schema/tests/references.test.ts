import { describe, expect, it } from 'vitest';
import { type CgraphIssue, parseCgraph } from '../src/index.ts';
import { edgeId, type LooseDocument, loadFixture } from './helpers.ts';

const referenceIssues = (change: (doc: LooseDocument) => void): CgraphIssue[] => {
  const doc = loadFixture();
  change(doc);
  const result = parseCgraph(doc);
  return result.ok ? [] : result.issues;
};

/** Gives an edge a new id and keeps the steps that use it pointing at it. */
const renameEdge = (doc: LooseDocument, index: number, id: string) => {
  const old = doc.edges[index].id;
  doc.edges[index].id = id;
  for (const action of doc.actions) {
    for (const step of action.steps) if (step.edge === old) step.edge = id;
  }
};

const ENTRY = "src/routes/auth.js#router.post('/auth/login')$0";

describe('parseCgraph — references between sections', () => {
  it('reports edges that point at unknown nodes', () => {
    expect(
      referenceIssues((d) => {
        d.edges[0].to = 'src/services/auth.js#AuthService.logon';
      }),
    ).toEqual([
      {
        kind: 'reference',
        path: '/edges/0/to',
        message: 'points to unknown node "src/services/auth.js#AuthService.logon"',
      },
    ]);
  });

  it('checks the other ways into an action', () => {
    const issues = referenceIssues((d) => {
      d.actions[0].also = ['pkg:bcrypt#compare', 'src/lib/logger.js#log', 'gone'];
    });
    expect(issues.map(({ path, message }) => `${path} ${message}`)).toEqual([
      '/actions/0/also/1 "src/lib/logger.js#log" must be listed in the action\'s nodes',
      '/actions/0/also/2 points to unknown node "gone"',
    ]);
  });

  it('reports nodes in unknown modules, but accepts pkg: and unresolved: modules', () => {
    expect(
      referenceIssues((d) => {
        d.nodes[2].module = 'src/lib/tokens.js';
        d.nodes[0].module = 'unresolved:./missing';
      }),
    ).toEqual([
      {
        kind: 'reference',
        path: '/nodes/2/module',
        message: 'points to unknown module "src/lib/tokens.js"',
      },
    ]);
  });

  it('reports imports from unknown local modules', () => {
    expect(
      referenceIssues((d) => {
        d.modules[2].imports[0].from = 'src/services/oauth.js';
      }),
    ).toEqual([
      {
        kind: 'reference',
        path: '/modules/2/imports/0/from',
        message: 'points to unknown module "src/services/oauth.js"',
      },
    ]);
  });

  it('reports duplicate ids', () => {
    expect(
      referenceIssues((d) => {
        d.edges[3].id = d.edges[0].id;
        d.nodes.push({ ...d.nodes[0] });
        d.stats.nodes = 6;
      }),
    ).toEqual([
      { kind: 'reference', path: '/edges/3/id', message: 'duplicates id "e:ed05"' },
      { kind: 'reference', path: '/nodes/5/id', message: 'duplicates id "pkg:bcrypt#compare"' },
    ]);
  });

  it('reports an action whose entry is not one of its nodes', () => {
    expect(
      referenceIssues((d) => {
        d.actions[0].nodes = d.actions[0].nodes.filter((id: string) => id !== ENTRY);
        d.actions[0].steps = [];
      }),
    ).toEqual([
      {
        kind: 'reference',
        path: '/actions/0/entry',
        message: `"${ENTRY}" must be listed in the action's nodes`,
      },
    ]);
  });

  it('reports action nodes and steps that do not exist', () => {
    expect(
      referenceIssues((d) => {
        d.actions[0].nodes.push('src/ghost.js#ghost');
        d.actions[0].steps.push({ edge: 'e:ffff', depth: 1 });
      }),
    ).toEqual([
      {
        kind: 'reference',
        path: '/actions/0/nodes/4',
        message: 'points to unknown node "src/ghost.js#ghost"',
      },
      {
        kind: 'reference',
        path: '/actions/0/steps/3/edge',
        message: 'points to unknown edge "e:ffff"',
      },
    ]);
  });

  it("reports steps whose edge leaves the action's nodes", () => {
    expect(
      referenceIssues((d) => {
        d.actions[0].steps.push({ edge: 'e:b3cf', depth: 2 });
      }),
    ).toEqual([
      {
        kind: 'reference',
        path: '/actions/0/steps/3/edge',
        message: 'connects "src/lib/logger.js#log", which is not in the action\'s nodes',
      },
    ]);
  });

  it('keeps features and actions pointing at each other', () => {
    expect(
      referenceIssues((d) => {
        d.features.push({ id: 'feat:account', name: 'Account', source: 'directory', actions: [] });
        d.actions[0].feature = 'feat:account';
        d.stats.features = 2;
      }),
    ).toEqual([
      {
        kind: 'reference',
        path: '/actions/0/feature',
        message: 'is "feat:account", but feature "feat:auth" lists this action',
      },
    ]);
  });

  it('reports an action listed by a second feature', () => {
    expect(
      referenceIssues((d) => {
        d.features.push({
          id: 'feat:session',
          name: 'Session',
          source: 'directory',
          actions: ['act:POST /auth/login'],
        });
        d.stats.features = 2;
      }),
    ).toEqual([
      {
        kind: 'reference',
        path: '/features/1/actions/0',
        message: 'lists "act:POST /auth/login", which belongs to "feat:auth"',
      },
    ]);
  });

  it('reports an action that no feature lists', () => {
    expect(
      referenceIssues((d) => {
        d.features[0].actions = [];
      }),
    ).toEqual([
      {
        kind: 'reference',
        path: '/actions/0/feature',
        message: 'is "feat:auth", but that feature does not list this action',
      },
    ]);
  });

  it('reports features listing unknown actions and actions with unknown features', () => {
    expect(
      referenceIssues((d) => {
        d.features[0].actions.push('act:GET /auth/me');
        d.actions[0].feature = 'feat:billing';
      }),
    ).toEqual([
      {
        kind: 'reference',
        path: '/actions/0/feature',
        message: 'points to unknown feature "feat:billing"',
      },
      {
        kind: 'reference',
        path: '/features/0/actions/1',
        message: 'points to unknown action "act:GET /auth/me"',
      },
    ]);
  });

  it('reports stats that do not match the section sizes', () => {
    expect(
      referenceIssues((d) => {
        d.stats.edges = 40;
        d.stats.modules = 3;
      }),
    ).toEqual([
      { kind: 'reference', path: '/stats/edges', message: 'is 40, but there are 4 edges' },
      { kind: 'reference', path: '/stats/modules', message: 'is 3, but there are 4 modules' },
    ]);
  });
});

describe('parseCgraph — views', () => {
  const view = (more: object = {}) => ({
    id: 'view:Service',
    name: 'Service',
    entry: 'src/services/auth.js#AuthService.login',
    nodes: ['src/services/auth.js#AuthService.login', 'pkg:bcrypt#compare'],
    steps: [],
    ...more,
  });

  it('accepts a map with views, and one without', () => {
    expect(
      referenceIssues((d) => {
        d.views = [view()];
      }),
    ).toEqual([]);
    expect(referenceIssues(() => {})).toEqual([]);
  });

  it('checks a view as it checks an action', () => {
    const issues = referenceIssues((d) => {
      d.views = [
        view({ nodes: ['pkg:bcrypt#compare', 'gone'], steps: [{ edge: 'e:0000', depth: 1 }] }),
        view(),
      ];
    });
    expect(issues.map(({ path, message }) => `${path} ${message}`)).toEqual([
      '/views/0/entry "src/services/auth.js#AuthService.login" must be listed in the view\'s nodes',
      '/views/0/nodes/1 points to unknown node "gone"',
      '/views/0/steps/0/edge points to unknown edge "e:0000"',
      '/views/1/id duplicates id "view:Service"',
    ]);
  });
});

describe('parseCgraph — spans and edge ids', () => {
  it('accepts a span that is one point or runs forward', () => {
    expect(
      referenceIssues((d) => {
        d.nodes[0].span = [3, 4, 3, 4];
        d.nodes[1].span = [3, 4, 3, 9];
        d.nodes[2].span = [3, 40, 4, 0];
      }),
    ).toEqual([]);
  });

  it.each([
    ['ends on an earlier line', [10, 5, 2, 0]],
    ['ends on the same line, before it starts', [10, 5, 10, 4]],
  ])('reports a span that %s', (_name, span) => {
    expect(
      referenceIssues((d) => {
        d.nodes[1].span = span;
      }),
    ).toEqual([
      {
        kind: 'reference',
        path: '/nodes/1/span',
        message: `ends at ${span[2]}:${span[3]}, before it starts at ${span[0]}:${span[1]}`,
      },
    ]);
  });

  it('reports an edge id that is not the hash of the edge', () => {
    const issues = referenceIssues((d) => {
      renameEdge(d, 1, 'e:ffff');
    });
    expect(issues).toEqual([
      {
        kind: 'reference',
        path: '/edges/1/id',
        message:
          'is "e:ffff", but an edge id is "e:" plus the start of the sha1 of from|to|kind|at',
      },
    ]);
  });

  it('reports an id with fewer than 4 hex characters or none at all', () => {
    const edge = loadFixture().edges[0];
    const id = edge.id as string;
    for (const short of [id.slice(0, 4), 'e:', id.replace('e:', 'x:')]) {
      const issues = referenceIssues((d) => {
        renameEdge(d, 0, short);
      });
      expect(issues.map((issue) => issue.path)).toContain('/edges/0/id');
    }
  });

  it('accepts a longer prefix of the hash, as written when two edges collide', () => {
    expect(
      referenceIssues((d) => {
        renameEdge(d, 0, edgeId(d.edges[0], 6));
      }),
    ).toEqual([]);
  });
});
