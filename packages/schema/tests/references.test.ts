import { describe, expect, it } from 'vitest';
import { type CgraphIssue, parseCgraph } from '../src/index.ts';
import { type LooseDocument, loadFixture } from './helpers.ts';

const referenceIssues = (change: (doc: LooseDocument) => void): CgraphIssue[] => {
  const doc = loadFixture();
  change(doc);
  const result = parseCgraph(doc);
  return result.ok ? [] : result.issues;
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
        d.edges[3].id = 'e:1a2b';
        d.nodes.push({ ...d.nodes[0] });
        d.stats.nodes = 6;
      }),
    ).toEqual([
      { kind: 'reference', path: '/edges/3/id', message: 'duplicates id "e:1a2b"' },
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
        d.actions[0].steps.push({ edge: 'e:7a8b', depth: 2 });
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
