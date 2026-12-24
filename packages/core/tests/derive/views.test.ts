import { type CgraphEdge, combined } from '@clario/schema';
import { describe, expect, it } from 'vitest';
import { derive, type Graph, impact, viewTrail } from '../../src/index.ts';
import { type EdgeSpec, fn, graphOf } from './helpers.ts';

const id = (name: string) => `src/${name}.js#${name}`;
const nodes = new Map<string, ReturnType<typeof fn>>();
const edges: EdgeSpec[] = [];
let line = 0;
const link = (from: string, to: string, kind: CgraphEdge['kind'] = 'call') => {
  for (const name of [from, to]) if (!nodes.has(name)) nodes.set(name, fn(id(name)));
  line += 1;
  edges.push({
    from: id(from),
    to: id(to),
    at: [line, 0],
    kind,
    id: `e:${line.toString(16).padStart(4, '0')}`,
  });
};
/** `name` calls `count` functions of its own. */
const busy = (name: string, count: number) => {
  for (let i = 0; i < count; i++) link(name, `${name}Work${i}`);
};

// Page -> Header (small), Panel -> Sheet, Wrapper -> Table; Other -> Panel. Sheet leads back to Panel.
busy('Page', 5);
link('Page', 'Header', 'renders');
busy('Header', 3);
link('Page', 'Panel', 'renders');
busy('Panel', 30);
link('Panel', 'Sheet', 'renders');
busy('Sheet', 26);
link('Sheet', 'Panel', 'renders');
link('Page', 'Wrapper', 'renders');
link('Wrapper', 'Table', 'renders');
busy('Table', 40);
link('Page', 'loadAll');
busy('loadAll', 35);
link('Other', 'Panel', 'renders');
link('Small', 'Tiny', 'renders');
link('Small', 'Table', 'renders');

const graph: Graph = graphOf([...nodes.values()], edges);
const entry = (name: string) => ({
  node: id(name),
  name,
  trigger: { kind: 'ui' as const, detector: 'x' },
});
const entries = ['Page', 'Other'].map(entry);
const boundaries = ['Header', 'Panel', 'Sheet', 'Wrapper', 'Table'].map(id);
const short = (node: string) => node.slice(node.indexOf('#') + 1);
const run = (more: object = {}) => derive({ graph, entries, boundaries, ...more });
const targets = (derived: ReturnType<typeof derive>, steps: { edge: string }[]) => {
  const byId = new Map(derived.edges.map((edge) => [edge.id, edge]));
  return steps.map(({ edge }) => short(byId.get(edge)?.to ?? ''));
};

describe('views', () => {
  it('are the boundaries that are big once their own views are taken out', () => {
    const { views } = run();
    expect(views.map((view) => `${view.id} ${view.steps.length}`)).toEqual([
      'view:Panel 31',
      'view:Sheet 27',
      'view:Table 40',
    ]);
  });

  it('are one step of the path that shows them, and everything small stays in place', () => {
    const derived = run();
    const page = derived.actions.find((action) => action.name === 'Page');
    const shown = targets(derived, page?.steps ?? []);
    expect(shown).toEqual(
      expect.arrayContaining([
        'Header',
        'HeaderWork0',
        'Panel',
        'Wrapper',
        'Table',
        'loadAllWork0',
      ]),
    );
    expect(shown).not.toContain('PanelWork0');
    expect(shown).not.toContain('TableWork0');
    expect(page?.nodes).toContain(id('Panel'));
    expect(page?.nodes).not.toContain(id('PanelWork0'));
  });

  it('leave a path that is short as it is whole', () => {
    const derived = run({
      entries: [entry('Small'), ...entries],
      options: { views: { splitOver: 50 } },
    });
    const small = derived.actions.find((action) => action.name === 'Small');
    expect(targets(derived, small?.steps ?? [])).toContain('TableWork0');
  });

  it('are not made when no long path needs them, when nothing is a boundary, or when turned off', () => {
    expect(
      derive({
        graph,
        entries: [entry('Sheet')],
        boundaries,
        options: { views: { splitOver: 500 } },
      }).views,
    ).toEqual([]);
    expect(derive({ graph, entries }).views).toEqual([]);
    expect(run({ options: { views: false } }).views).toEqual([]);
  });

  it('follow the size asked for', () => {
    expect(run({ options: { views: { minSteps: 30 } } }).views.map((view) => view.name)).toEqual([
      'Panel',
      'Table',
    ]);
  });

  it('never take the place of an action', () => {
    const derived = run({ entries: [...entries, entry('Panel')] });
    expect(derived.views.map((view) => view.name)).not.toContain('Panel');
  });

  it('come back together into the path they were taken from', () => {
    const whole = derive({ graph, entries }).actions.find((action) => action.name === 'Page');
    const derived = run();
    const page = derived.actions.find((action) => action.name === 'Page');
    if (!page || !whole) throw new Error('no page');
    const joined = combined(
      page,
      derived.views,
      new Map(derived.edges.map((edge) => [edge.id, edge])),
    );
    expect(joined.steps).toEqual(whole.steps);
    expect(joined.nodes).toEqual(whole.nodes);
  });
});

describe('impact through views', () => {
  const derived = run();

  it('still reaches every page, and says where in it the change is', () => {
    const { actions } = impact(derived, [{ file: 'src/SheetWork3.js' }]);
    expect(actions).toEqual(['act:Other', 'act:Page']);
    expect(viewTrail(derived, 'act:Page', [id('SheetWork3')])).toEqual(['Panel', 'Sheet']);
    expect(viewTrail(derived, 'act:Page', [id('HeaderWork0')])).toEqual([]);
  });
});
