import { beforeEach, describe, expect, it } from 'vitest';
import { page, userEvent } from 'vitest/browser';
import {
  expressAuthGraph,
  loginGraph,
  multiFeatureGraph,
  noisyGraph,
  unguardedGraph,
} from '../fixtures/graphs.ts';
import { bridgeFor, renderApp } from './support.tsx';

const sidebar = () => page.getByRole('complementary', { name: 'Features and actions' });
const search = () => page.getByRole('searchbox', { name: 'Find an action or function' });
const action = (name: string | RegExp) => sidebar().getByRole('button', { name });
const feature = (name: string) => sidebar().getByRole('button', { name: new RegExp(`^${name}`) });

beforeEach(async () => {
  await page.viewport(1440, 900);
  history.replaceState(null, '', location.pathname);
  localStorage.clear();
});

describe('feature tree', () => {
  it('shows each feature with its action count', async () => {
    await renderApp(bridgeFor(multiFeatureGraph()));
    await expect.element(feature('Auth')).toHaveTextContent('Auth (2)');
    await expect.element(feature('Orders')).toHaveTextContent('Orders (2)');
    await expect.element(feature('Nightly jobs')).toHaveTextContent('Nightly jobs (1)');
  });

  it('draws the icon from the .cgraph, or a guess from the name', async () => {
    await renderApp(bridgeFor(multiFeatureGraph()));
    const icon = (name: string) =>
      feature(name).element().querySelector('svg[data-icon]')?.getAttribute('data-icon');
    await expect.element(feature('Auth')).toBeVisible();
    expect(icon('Auth')).toBe('lock');
    expect(icon('Orders')).toBe('card');
    expect(icon('Nightly jobs')).toBe('clock');
  });

  it('lists actions under their feature, http ones as path and method', async () => {
    await renderApp(bridgeFor(multiFeatureGraph()));
    await expect.element(action(/\/auth\/login/)).toBeVisible();
    await expect.element(action(/\/auth\/login/).getByText('POST')).toBeVisible();
    await expect.element(action(/Place an order/)).toBeVisible();
    await expect.element(action(/cleanup/)).toBeVisible();
  });

  it('collapses and reopens a feature from its row', async () => {
    await renderApp(bridgeFor(multiFeatureGraph()));
    await feature('Auth').click();
    await expect.element(feature('Auth')).toHaveAttribute('aria-expanded', 'false');
    await expect.element(action(/\/auth\/login/)).not.toBeInTheDocument();
    await feature('Auth').click();
    await expect.element(action(/\/auth\/login/)).toBeVisible();
  });

  it('gives each leaf its own elbow and only non-last leaves a trunk', async () => {
    await renderApp(bridgeFor(multiFeatureGraph()));
    const leaf = (name: string | RegExp) => action(name).element().closest('li') as HTMLElement;
    await expect.element(action(/\/auth\/login/)).toBeVisible();
    const first = leaf(/\/auth\/login/);
    const last = leaf(/\/auth\/logout/);
    const width = (
      el: HTMLElement,
      pseudo: '::before' | '::after',
      side: 'borderBottomWidth' | 'borderLeftWidth',
    ) => Number.parseFloat(getComputedStyle(el, pseudo)[side]);
    expect(width(first, '::before', 'borderBottomWidth')).toBeGreaterThan(0);
    expect(width(last, '::before', 'borderBottomWidth')).toBeGreaterThan(0);
    expect(width(first, '::after', 'borderLeftWidth')).toBeGreaterThan(0);
    expect(width(last, '::after', 'borderLeftWidth')).toBe(0);
  });
});

describe('selecting an action', () => {
  it('marks it current and names it in the breadcrumb', async () => {
    await renderApp(bridgeFor(multiFeatureGraph()));
    await action(/\/auth\/logout/).click();
    await expect.element(action(/\/auth\/logout/)).toHaveAttribute('aria-current', 'true');
    await expect.element(action(/\/auth\/login/)).toHaveAttribute('aria-current', 'false');
    const crumbs = page.getByRole('navigation', { name: 'Breadcrumb' });
    await expect.element(crumbs.getByText('shop-api')).toBeVisible();
    await expect.element(crumbs.getByText('Auth')).toBeVisible();
    await expect.element(crumbs.getByText('POST /auth/logout')).toBeVisible();
  });

  it('draws the chosen path on the canvas', async () => {
    await renderApp(bridgeFor(multiFeatureGraph()));
    await action(/\/auth\/login/).click();
    await expect
      .poll(() => document.querySelectorAll('main [data-node-id]').length)
      .toBeGreaterThanOrEqual(4);
  });

  it('keeps the chosen action in the address bar', async () => {
    await renderApp(bridgeFor(multiFeatureGraph()));
    await action(/Place an order/).click();
    await expect.poll(() => new URLSearchParams(location.search).get('a')).toBe('act:POST /orders');
  });

  it('opens on the action named in the address bar', async () => {
    history.replaceState(null, '', `?a=${encodeURIComponent('act:GET /orders')}`);
    await renderApp(bridgeFor(multiFeatureGraph()));
    await expect.element(action(/\/orders/).first()).toHaveAttribute('aria-current', 'true');
  });

  it('ignores an address-bar action the map does not have', async () => {
    history.replaceState(null, '', '?a=act%3Anope');
    await renderApp(bridgeFor(multiFeatureGraph()));
    await expect.element(page.getByText('Pick an action to light its path.')).toBeVisible();
  });

  it('goes back to the overview on Escape', async () => {
    await renderApp(bridgeFor(multiFeatureGraph()));
    await action(/\/auth\/login/).click();
    await userEvent.keyboard('{Escape}');
    await expect.element(page.getByText('Pick an action to light its path.')).toBeVisible();
    await expect.element(action(/\/auth\/login/)).toHaveAttribute('aria-current', 'false');
  });
});

describe('search', () => {
  it('filters actions as you type and updates the counts', async () => {
    await renderApp(bridgeFor(multiFeatureGraph()));
    await search().fill('orders');
    await expect.element(feature('Orders')).toHaveTextContent('Orders (2)');
    await expect.element(feature('Auth')).not.toBeInTheDocument();
    await search().fill('place');
    await expect.element(feature('Orders')).toHaveTextContent('Orders (1)');
  });

  it('opens collapsed features while a query is active', async () => {
    await renderApp(bridgeFor(multiFeatureGraph()));
    await feature('Auth').click();
    await search().fill('logout');
    await expect.element(action(/\/auth\/logout/)).toBeVisible();
  });

  it('says so when nothing matches', async () => {
    await renderApp(bridgeFor(multiFeatureGraph()));
    await search().fill('zzz');
    await expect.element(sidebar().getByText('Nothing matches "zzz".')).toBeVisible();
  });

  it('is reached with / and with Ctrl+K', async () => {
    await renderApp(bridgeFor(multiFeatureGraph()));
    await expect.element(feature('Auth')).toBeVisible();
    await userEvent.keyboard('/');
    await expect.element(search()).toHaveFocus();
    await userEvent.keyboard('{Escape}');
    await expect.element(search()).not.toHaveFocus();
    await userEvent.keyboard('{Control>}k{/Control}');
    await expect.element(search()).toHaveFocus();
  });

  it('lets a slash be typed once the field has focus', async () => {
    await renderApp(bridgeFor(multiFeatureGraph()));
    await search().click();
    await userEvent.keyboard('/auth');
    await expect.element(search()).toHaveValue('/auth');
  });

  it('clears the query on the first Escape and leaves the field on the second', async () => {
    await renderApp(bridgeFor(multiFeatureGraph()));
    await search().fill('orders');
    await userEvent.keyboard('{Escape}');
    await expect.element(search()).toHaveValue('');
    await expect.element(search()).toHaveFocus();
    await userEvent.keyboard('{Escape}');
    await expect.element(search()).not.toHaveFocus();
  });
});

describe('search and collapsing', () => {
  it('does not silently collapse a feature when its row is clicked during a search', async () => {
    await renderApp(bridgeFor(multiFeatureGraph()));
    await search().fill('orders');
    await expect.element(feature('Orders')).toHaveAttribute('aria-disabled', 'true');
    (feature('Orders').element() as HTMLElement).click();
    await search().fill('');
    await expect.element(feature('Orders')).toHaveAttribute('aria-expanded', 'true');
    await expect.element(feature('Orders')).not.toHaveAttribute('aria-disabled', 'true');
  });

  it('still collapses a feature by hand when no search is active', async () => {
    await renderApp(bridgeFor(multiFeatureGraph()));
    await feature('Orders').click();
    await expect.element(feature('Orders')).toHaveAttribute('aria-expanded', 'false');
  });
});

describe('noise line', () => {
  it('lists each name once, at most five, then how many more', async () => {
    const errors: unknown[][] = [];
    const original = console.error;
    console.error = (...args: unknown[]) => errors.push(args);
    try {
      await renderApp(bridgeFor(noisyGraph()));
      await expect.element(sidebar().getByText(/and 2 more/)).toBeVisible();
      const line = sidebar()
        .getByText(/Hidden as noise/)
        .element();
      expect(line.querySelectorAll('code')).toHaveLength(5);
      expect(errors.filter((args) => String(args[0]).includes('same key'))).toEqual([]);
    } finally {
      console.error = original;
    }
  });

  it('names the functions Clario hid as noise', async () => {
    await renderApp(bridgeFor(loginGraph()));
    await expect.element(sidebar().getByText(/Hidden as noise/)).toBeVisible();
    await expect.element(sidebar().getByText('log', { exact: true })).toBeVisible();
  });
});

describe('finding a function', () => {
  const inspector = () => page.getByRole('complementary', { name: 'Inspector' });
  const title = () => inspector().getByRole('heading', { level: 2 });
  const found = () => sidebar().getByRole('list', { name: 'Functions' });

  it('lists functions under the actions, and lights the path to the one picked', async () => {
    await renderApp(bridgeFor(expressAuthGraph()));
    await search().fill('findByEmail');
    await found()
      .getByRole('button', { name: /findByEmail/ })
      .click();
    await expect.element(title()).toHaveTextContent('findByEmail');
    await expect.element(page.getByText('step 2 / 5')).toBeVisible();
  });

  it('opens the first result with Enter, and walks the results with the arrows', async () => {
    await renderApp(bridgeFor(expressAuthGraph()));
    await search().fill('token');
    await userEvent.keyboard('{ArrowDown}{ArrowDown}');
    await expect.poll(() => document.activeElement?.textContent).toMatch(/^verifyToken/);
    await userEvent.keyboard('{ArrowUp}{ArrowUp}');
    await expect.poll(() => document.activeElement?.tagName).toBe('INPUT');
    await userEvent.keyboard('{Enter}');
    await expect.element(title()).toHaveTextContent('signToken');
  });

  it('shows a function no action is known to run, and says so', async () => {
    await renderApp(bridgeFor(unguardedGraph()));
    await search().fill('verifyToken');
    await userEvent.keyboard('{Enter}');
    await expect.element(title()).toHaveTextContent('verifyToken');
    await expect.element(page.getByText('No action is known to run verifyToken.')).toBeVisible();
    await expect.element(inspector().getByRole('list', { name: 'Called by' })).toBeVisible();
    (search().element() as HTMLElement).blur();
    await userEvent.keyboard('{Escape}');
    await expect.element(page.getByText('Pick an action to light its path.')).toBeVisible();
  });
});
