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
