import { beforeEach, describe, expect, it } from 'vitest';
import { page } from 'vitest/browser';
import { VIEWS, viewsGraph } from '../fixtures/graphs.ts';
import { bridgeFor, renderApp } from './support.tsx';

const { home, sheet, node } = VIEWS;
const nodes = () =>
  [...document.querySelectorAll<HTMLElement>('[data-node-id]')]
    .map((el) => (el.dataset.nodeId ?? '').split('#')[1])
    .sort();
const crumbs = () => page.getByRole('navigation', { name: 'Breadcrumb' });

async function open(search = `?a=${encodeURIComponent(home)}`) {
  history.replaceState(null, '', search);
  await renderApp(bridgeFor(viewsGraph()));
  await expect.poll(() => nodes().length).toBeGreaterThan(0);
}

beforeEach(async () => {
  await page.viewport(1440, 900);
  localStorage.clear();
});

describe('a page with views', () => {
  it('shows a view as one card with a way in, and a way back in the breadcrumb', async () => {
    await open();
    expect(nodes()).toEqual(['Home', 'Panel', 'load', 'save']);
    await page.getByRole('button', { name: 'Open Panel, 2 steps' }).click();
    await expect.poll(nodes).toEqual(['Panel', 'Sheet', 'list']);
    await crumbs().getByRole('button', { name: '/home' }).click();
    await expect.poll(nodes).toEqual(['Home', 'Panel', 'load', 'save']);
    await expect.element(page.getByText('step 2 / 3')).toBeVisible();
  });

  it('draws the whole path when combined, and offers no way in then', async () => {
    await open();
    await page.getByRole('radio', { name: 'Combined' }).click();
    await expect.poll(nodes).toHaveLength(7);
    await expect.element(page.getByRole('button', { name: /^Open Panel/ })).not.toBeInTheDocument();
    expect(new URLSearchParams(location.search).get('v')).toBe('combined');
    await page.getByRole('radio', { name: 'Split' }).click();
    await expect.poll(nodes).toHaveLength(4);
  });

  it('lists the views under the page that is open, down to the one shown', async () => {
    await open();
    const under = (name: string) => page.getByRole('list', { name: `Views of ${name}` });
    await expect.element(under('/home').getByRole('button', { name: /Panel/ })).toBeVisible();
    await expect.element(under('/about')).not.toBeInTheDocument();
    await under('/home').getByRole('button', { name: /Panel/ }).click();
    await under('Panel').getByRole('button', { name: /Sheet/ }).click();
    await expect.poll(nodes).toEqual(['Panel', 'Sheet', 'submit']);
    await expect.element(crumbs()).toHaveTextContent('shop-api/Pages//home/Panel/Sheet');
  });

  it('opens a view from the inspector', async () => {
    await open(`?a=${encodeURIComponent(home)}&s=2`);
    await page.getByRole('button', { name: 'Open view' }).click();
    await expect.poll(nodes).toEqual(['Panel', 'Sheet', 'list']);
  });

  it('opens a link to a view by itself, and Back leaves it', async () => {
    await open(`?a=${encodeURIComponent(sheet)}`);
    expect(nodes()).toContain('submit');
    expect(new URLSearchParams(location.search).get('a')).toBe(sheet);
    await expect.element(crumbs()).toHaveTextContent('shop-api/Pages//home/Panel/Sheet');
    await crumbs().getByRole('button', { name: 'Panel' }).click();
    await expect.poll(nodes).toContain('list');
    history.back();
    await expect.poll(nodes).toContain('submit');
  });

  it('draws every level of the list with the same elbows', async () => {
    await open(`?a=${encodeURIComponent(sheet)}`);
    await expect.element(page.getByRole('list', { name: 'Views of Panel' })).toBeVisible();
    const levels = [...document.querySelectorAll('.tree .leaf')].map((leaf) => {
      const style = getComputedStyle(leaf, '::before');
      return `${style.borderLeftStyle} ${style.borderBottomStyle} ${style.borderBottomLeftRadius}`;
    });
    expect(levels).toHaveLength(4);
    expect(new Set(levels)).toEqual(new Set(['solid solid 8px']));
  });

  it('has no switch on a path without views', async () => {
    const graph = viewsGraph();
    await renderApp(bridgeFor({ ...graph, views: [] }));
    await page.getByRole('button', { name: '/home' }).first().click();
    await expect
      .poll(() => document.querySelector(`[data-node-id="${node('Home')}"]`))
      .not.toBeNull();
    await expect.element(page.getByRole('radio', { name: 'Combined' })).not.toBeInTheDocument();
  });
});

describe('an action with more than one way in', () => {
  const many = () => {
    const graph = viewsGraph();
    const [action] = graph.actions;
    if (!action) throw new Error('fixture changed');
    action.also = [node('load'), node('save')];
    return graph;
  };

  it('says how many there are in the list, and names the others at its start', async () => {
    history.replaceState(null, '', `?a=${encodeURIComponent(home)}`);
    await renderApp(bridgeFor(many()));
    await expect
      .element(page.getByTitle('/home, started from 3 places'))
      .toHaveTextContent('/home×3');
    const others = page.getByRole('list', { name: 'Also started by' });
    await expect.element(others.getByRole('button', { name: /load/ })).toBeVisible();
    await others.getByRole('button', { name: /save/ }).click();
    await expect.element(page.getByRole('heading', { level: 2 })).toHaveTextContent('save');
  });
});

describe('the list of views', () => {
  /** /home -> Panel and Sheet; Panel -> Sheet. Four more pages lead into Sheet. */
  const shared = () => {
    const graph = viewsGraph();
    const [first] = graph.actions;
    const step = graph.views?.[0]?.steps[1];
    if (!first || !step) throw new Error('fixture changed');
    const into = (action: typeof first) => ({
      ...action,
      nodes: [...new Set([...action.nodes, node('Panel'), node('Sheet')])].sort(),
      steps: [...action.steps, step],
    });
    const more = [1, 2, 3, 4].map((i) => into({ ...first, id: `act:/p${i}`, name: `/p${i}` }));
    const actions = [into(first), ...graph.actions.slice(1), ...more];
    const [feature] = graph.features;
    if (!feature) throw new Error('fixture changed');
    return {
      ...graph,
      actions,
      features: [{ ...feature, actions: actions.map(({ id }) => id) }],
      stats: { ...graph.stats, actions: actions.length },
    };
  };
  const current = () =>
    [...document.querySelectorAll<HTMLElement>('nav [aria-current="true"]')].map((el) => el.title);

  it('marks a view only where it was entered, though it is listed in two places', async () => {
    const trail = [home, VIEWS.panel].map((id) => `&in=${encodeURIComponent(id)}`).join('');
    history.replaceState(null, '', `?a=${encodeURIComponent(sheet)}${trail}`);
    await renderApp(bridgeFor(shared()));
    await expect.element(page.getByRole('list', { name: 'Views of Panel' })).toBeVisible();
    expect(current()).toEqual(['Sheet, 2 steps']);
    const marked = document.querySelector('nav [aria-current="true"]');
    expect(marked?.closest('ul')?.getAttribute('aria-label')).toBe('Views of Panel');
  });

  it('keeps what most pages share out of the way, one click from sight', async () => {
    history.replaceState(null, '', `?a=${encodeURIComponent(home)}`);
    await renderApp(bridgeFor(shared()));
    const views = page.getByRole('list', { name: 'Views of /home' });
    const more = views.getByRole('button', { name: '2 shared views' });
    await expect.element(more).toBeVisible();
    await expect.element(views.getByTitle('Sheet, 2 steps')).not.toBeInTheDocument();
    await more.click();
    await expect.element(views.getByTitle('Sheet, 2 steps')).toBeVisible();
  });
});
