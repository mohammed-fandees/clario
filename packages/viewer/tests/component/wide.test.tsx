import { beforeEach, describe, expect, it } from 'vitest';
import { page } from 'vitest/browser';
import { WIDE, wideGraph } from '../fixtures/graphs.ts';
import { bridgeFor, renderApp } from './support.tsx';

const nodes = () => document.querySelectorAll('[data-node-id]').length;

beforeEach(async () => {
  await page.viewport(1440, 900);
  localStorage.clear();
  history.replaceState(null, '', `?a=${encodeURIComponent(WIDE.action)}`);
  await renderApp(bridgeFor(wideGraph()));
  await expect.poll(nodes).toBeGreaterThan(0);
});

describe('a page that calls a great many functions', () => {
  it('opens on the ten that matter, and shows the rest and hides them again on a click', async () => {
    await expect.poll(nodes).toBe(26);
    await page.getByRole('button', { name: 'Show 20 smaller calls from /wide' }).click();
    await expect.poll(nodes).toBe(46);
    await page.getByRole('button', { name: 'Hide 20 smaller calls from /wide' }).click();
    await expect.poll(nodes).toBe(26);
  });
});
