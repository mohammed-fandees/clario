import { describe, expect, it } from 'vitest';
import { pathProgress } from '../../src/canvas/path-state.ts';
import { buildGraphIndex } from '../../src/data/graph.ts';
import { pathSteps } from '../../src/data/steps.ts';
import { expressAuthGraph, REPEATED_CALL, repeatedCallGraph } from '../fixtures/graphs.ts';

const plain = buildGraphIndex(expressAuthGraph());
const repeated = buildGraphIndex(repeatedCallGraph());
const actionOf = (index: typeof plain) => {
  const action = index.actionsById.get(REPEATED_CALL.action);
  if (!action) throw new Error('fixture changed');
  return action;
};

describe('pathSteps', () => {
  it('keeps one step per edge when no call repeats', () => {
    const steps = pathSteps(plain, actionOf(plain));
    expect(steps.map((s) => s.count)).toEqual([1, 1, 1, 1, 1]);
    expect(steps.map((s) => s.edge.id)).toEqual(['e:79c0', 'e:ea52', 'e:b7ce', 'e:2db3', 'e:f02e']);
  });

  it('folds calls to the same function that follow each other into one step', () => {
    const steps = pathSteps(repeated, actionOf(repeated));
    expect(steps).toHaveLength(5);
    expect(steps[1]?.count).toBe(3);
    expect(steps[1]?.edges.map((edge) => edge.id)).toEqual([...REPEATED_CALL.edges]);
    expect(steps[1]?.edge.id).toBe('e:ea52');
  });

  it('does not fold calls that something else separates', () => {
    const doc = repeatedCallGraph();
    const action = doc.actions.find((a) => a.id === REPEATED_CALL.action);
    if (!action) throw new Error('fixture changed');
    const depth = action.steps[1]?.depth ?? 1;
    const order = ['e:79c0', 'e:ea52', 'e:b7ce', 'e:ea53', 'e:ea54', 'e:2db3', 'e:f02e'];
    action.steps = order.map((edge) => ({ edge, depth }));
    const steps = pathSteps(buildGraphIndex(doc), action);
    expect(steps.map((s) => s.count)).toEqual([1, 1, 1, 2, 1, 1]);
  });
});

describe('pathProgress with repeated calls', () => {
  const action = actionOf(repeated);

  it('counts a run of repeated calls as one step', () => {
    expect(pathProgress(repeated, action, 99).step).toBe(5);
    expect(pathProgress(repeated, action, 3).currentEdge?.id).toBe('e:b7ce');
  });

  it('reports how many calls each step stands for', () => {
    expect(pathProgress(repeated, action, 0).repeats).toEqual([1, 3, 1, 1, 1]);
  });

  it('puts every edge of a run on the same step', () => {
    const { stepOfEdge } = pathProgress(repeated, action, 0);
    expect(REPEATED_CALL.edges.map((id) => stepOfEdge.get(id))).toEqual([2, 2, 2]);
  });
});
