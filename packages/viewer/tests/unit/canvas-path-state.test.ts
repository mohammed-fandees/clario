import { describe, expect, it } from 'vitest';
import { edgeLook, nodeState, pathProgress } from '../../src/canvas/path-state.ts';
import { buildGraphIndex } from '../../src/data/graph.ts';
import { expressAuthGraph } from '../fixtures/graphs.ts';

const index = buildGraphIndex(expressAuthGraph());
const login = index.actionsById.get('act:POST /auth/login');
if (!login) throw new Error('fixture changed');

const ENTRY = login.entry;
const LOGIN = 'src/services/auth.js#AuthService.login';
const FIND = 'src/repo/users.js#findByEmail';
const SIGN = 'pkg:jsonwebtoken#sign';

describe('pathProgress', () => {
  it('has only the entry reached before the first step', () => {
    const progress = pathProgress(index, login, 0);
    expect([...progress.reached]).toEqual([ENTRY]);
    expect(progress.now).toBe(ENTRY);
    expect(progress.currentEdge).toBeUndefined();
  });

  it('reaches one more node with each step, in step order', () => {
    const progress = pathProgress(index, login, 2);
    expect([...progress.reached]).toEqual([ENTRY, LOGIN, FIND]);
    expect(progress.now).toBe(FIND);
    expect(progress.currentEdge?.id).toBe('e:ea52');
  });

  it('numbers each node by the step that reaches it', () => {
    const { stepOf } = pathProgress(index, login, 5);
    expect(stepOf.get(LOGIN)).toBe(1);
    expect(stepOf.get(FIND)).toBe(2);
    expect(stepOf.get(SIGN)).toBe(5);
    expect(stepOf.has(ENTRY)).toBe(false);
  });

  it('clamps a step beyond the end or before the start', () => {
    expect(pathProgress(index, login, 99).step).toBe(5);
    expect(pathProgress(index, login, -3).step).toBe(0);
  });

  it('lists the edges of every step', () => {
    expect(pathProgress(index, login, 0).stepEdges.map((edge) => edge.id)).toEqual([
      'e:79c0',
      'e:ea52',
      'e:b7ce',
      'e:2db3',
      'e:f02e',
    ]);
  });
});

describe('nodeState', () => {
  const base = { entry: ENTRY, reached: new Set([ENTRY, LOGIN]), now: LOGIN, selected: null };

  it('lights a node the path has reached', () => {
    expect(nodeState({ ...base, id: ENTRY, inAction: true }).tone).toBe('lit');
  });

  it('marks a node on the path that has not run yet as ahead', () => {
    expect(nodeState({ ...base, id: FIND, inAction: true }).tone).toBe('ahead');
  });

  it('dims a node outside the action', () => {
    expect(nodeState({ ...base, id: 'src/lib/logger.js#log', inAction: false }).tone).toBe('out');
  });

  it('marks exactly the current node as now', () => {
    expect(nodeState({ ...base, id: LOGIN, inAction: true }).now).toBe(true);
    expect(nodeState({ ...base, id: ENTRY, inAction: true }).now).toBe(false);
  });

  it('marks the node the user picked as selected, whatever its tone', () => {
    expect(nodeState({ ...base, id: FIND, inAction: true, selected: FIND })).toMatchObject({
      tone: 'ahead',
      selected: true,
    });
    expect(nodeState({ ...base, id: 'x', inAction: false, selected: 'x' }).selected).toBe(true);
  });
});

describe('edgeLook', () => {
  const edge = (confidence: 'certain' | 'likely' | 'guess' | 'unknown') => ({ confidence });
  const look = (
    confidence: 'certain' | 'likely' | 'guess' | 'unknown',
    tone: 'done' | 'ahead' | 'out',
    toNoise = false,
  ) => edgeLook({ edge: edge(confidence), tone, toNoise });

  it('draws a certain call solid and a likely one dashed', () => {
    expect(look('certain', 'out').dash).toBe('');
    expect(look('likely', 'out').dash).toBe('8 5');
  });

  it('keeps the dash on the lit path, so uncertainty stays visible', () => {
    expect(look('likely', 'done').dash).toBe('8 5');
  });

  it('draws a guessed call, an unknown one and a call into noise dotted', () => {
    expect(look('guess', 'out').dash).toBe('1 6');
    expect(look('unknown', 'out').dash).toBe('1 6');
    expect(look('certain', 'out', true).dash).toBe('1 6');
  });

  it('draws a call that already ran thick and amber', () => {
    expect(look('certain', 'done')).toMatchObject({ color: 'filament', width: 2.5, opacity: 1 });
  });

  it('draws a call still ahead thin and half dimmed, and others at 18%', () => {
    expect(look('certain', 'ahead')).toMatchObject({ color: 'muted', width: 1.5, opacity: 0.5 });
    expect(look('certain', 'out').opacity).toBe(0.18);
  });

  it('colours an unknown call off the path with the danger tone', () => {
    expect(look('unknown', 'out').color).toBe('danger');
    expect(look('unknown', 'done').color).toBe('filament');
  });
});
