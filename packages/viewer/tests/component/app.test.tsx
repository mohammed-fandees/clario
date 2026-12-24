import { beforeEach, describe, expect, it } from 'vitest';
import { page } from 'vitest/browser';
import { emptyGraph, loginGraph } from '../fixtures/graphs.ts';
import { bridgeFor, failingBridge, renderApp } from './support.tsx';

beforeEach(async () => {
  await page.viewport(1440, 900);
  localStorage.clear();
  delete document.documentElement.dataset.theme;
});

describe('app shell', () => {
  it('shows a loading state until the map arrives', async () => {
    let release: (graph: unknown) => void = () => {};
    const pending = new Promise((resolve) => {
      release = resolve;
    });
    await renderApp({ ...bridgeFor(null), loadGraph: () => pending });
    await expect.element(page.getByText(/Reading the map/)).toBeVisible();
    release(loginGraph());
    await expect.element(page.getByLabelText('Features and actions')).toBeVisible();
  });

  it('shows how much of the map has arrived, then that it is being checked', async () => {
    let tell: (share: number) => void = () => {};
    await renderApp({
      ...bridgeFor(null),
      loadGraph: (onProgress) => {
        tell = onProgress ?? tell;
        return new Promise(() => {});
      },
    });
    const bar = page.getByRole('progressbar', { name: 'Reading the map' });
    await expect.element(bar).toBeInTheDocument();
    expect(bar.element().hasAttribute('aria-valuenow')).toBe(false);
    tell(0.424);
    await expect.element(bar).toHaveAttribute('aria-valuenow', '42');
    tell(1);
    await expect
      .element(page.getByRole('progressbar', { name: 'Checking the map' }))
      .toBeInTheDocument();
  });

  it('lays out top bar, sidebar, canvas, timeline and inspector once loaded', async () => {
    await renderApp(bridgeFor(loginGraph()));
    await expect.element(page.getByRole('banner')).toBeVisible();
    await expect
      .element(page.getByRole('complementary', { name: 'Features and actions' }))
      .toBeVisible();
    await expect.element(page.getByRole('main', { name: 'Execution path' })).toBeVisible();
    await expect.element(page.getByLabelText('Timeline')).toBeVisible();
    await expect.element(page.getByRole('complementary', { name: 'Inspector' })).toBeVisible();
  });

  it('names the project in the top bar', async () => {
    await renderApp(bridgeFor(loginGraph()));
    await expect.element(page.getByRole('banner').getByText('shop-api')).toBeVisible();
  });

  it('lists each feature with its action count and summarises the map', async () => {
    await renderApp(bridgeFor(loginGraph()));
    await expect.element(page.getByRole('button', { name: /^Auth/ })).toBeVisible();
    await expect.element(page.getByText('(1)')).toBeVisible();
    await expect.element(page.getByText('5 functions · 4 calls')).toBeVisible();
  });

  it('asks the user to pick an action while none is selected', async () => {
    await renderApp(bridgeFor(loginGraph()));
    await expect.element(page.getByText('Pick an action to light its path.')).toBeVisible();
  });

  it('keeps the timeline controls disabled until there is a path', async () => {
    await renderApp(bridgeFor(loginGraph()));
    await expect.element(page.getByRole('button', { name: 'Previous step' })).toBeDisabled();
    await expect.element(page.getByRole('button', { name: 'Play' })).toBeDisabled();
    await expect.element(page.getByRole('button', { name: 'Next step' })).toBeDisabled();
  });
});

describe('empty and error states', () => {
  it('explains a map with no entry points', async () => {
    await renderApp(bridgeFor(emptyGraph()));
    await expect.element(page.getByText('No entry points found yet.')).toBeVisible();
    await expect
      .element(page.getByText(/routes, pages, commands, exports and files that run by themselves/))
      .toBeVisible();
    await expect.element(page.getByText('clario.config.json')).toBeVisible();
  });

  it('says so when the server is unreachable', async () => {
    await renderApp(failingBridge('unavailable'));
    await expect.element(page.getByRole('alert').getByText("Couldn't reach Clario.")).toBeVisible();
  });

  it('says so when there is no map yet', async () => {
    await renderApp(failingBridge('not-found'));
    await expect.element(page.getByRole('alert').getByText('No map found yet.')).toBeVisible();
  });

  it('lists what is wrong with a map that does not validate', async () => {
    const broken = { ...loginGraph(), nodes: [{ id: 'x', kind: 'function' }] };
    await renderApp(bridgeFor(broken));
    await expect
      .element(page.getByRole('alert').getByText(/doesn't match the \.cgraph format/))
      .toBeVisible();
    await expect.element(page.getByRole('list', { name: 'Problems' })).toBeVisible();
  });

  it('loads again when the user retries', async () => {
    let attempts = 0;
    const bridge = {
      ...bridgeFor(loginGraph()),
      loadGraph: async () => {
        attempts += 1;
        if (attempts === 1)
          throw new (await import('@clario/host-bridge')).HostBridgeError('unavailable', 'x');
        return loginGraph();
      },
    };
    await renderApp(bridge);
    await page.getByRole('button', { name: 'Try again' }).click();
    await expect.element(page.getByLabelText('Features and actions')).toBeVisible();
    expect(attempts).toBe(2);
  });
});

describe('theme', () => {
  it('switches to the other theme and remembers it', async () => {
    await renderApp(bridgeFor(loginGraph()));
    await page.getByRole('button', { name: /theme/i }).click();
    const chosen = document.documentElement.dataset.theme;
    expect(['light', 'dark']).toContain(chosen);
    expect(localStorage.getItem('clario-theme')).toBe(chosen);

    await page.getByRole('button', { name: /theme/i }).click();
    expect(document.documentElement.dataset.theme).not.toBe(chosen);
  });
});

describe('small screens', () => {
  it('stacks the panes in reading order under 900px', async () => {
    await page.viewport(400, 800);
    await renderApp(bridgeFor(loginGraph()));
    await expect.element(page.getByRole('main', { name: 'Execution path' })).toBeVisible();
    const top = (role: 'complementary' | 'main', name: string) =>
      page.getByRole(role, { name }).element().getBoundingClientRect().top;
    expect(top('complementary', 'Features and actions')).toBeLessThan(
      top('main', 'Execution path'),
    );
    expect(top('main', 'Execution path')).toBeLessThan(top('complementary', 'Inspector'));
  });
});
