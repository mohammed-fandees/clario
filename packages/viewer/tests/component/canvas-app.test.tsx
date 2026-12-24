import { beforeEach, describe, expect, it } from 'vitest';
import { page, userEvent } from 'vitest/browser';
import { expressAuthGraph } from '../fixtures/graphs.ts';
import { bridgeFor, renderApp } from './support.tsx';

const FIND = 'src/repo/users.js#findByEmail';
const nodeEl = (id: string) => document.querySelector<HTMLElement>(`[data-node-id="${id}"]`);
const login = () => page.getByRole('button', { name: /\/auth\/login/ });

beforeEach(async () => {
  await page.viewport(1440, 900);
  history.replaceState(null, '', location.pathname);
  localStorage.clear();
});

describe('canvas in the app', () => {
  it('draws the path of the action picked in the sidebar', async () => {
    await renderApp(bridgeFor(expressAuthGraph()));
    expect(document.querySelectorAll('[data-node-id]').length).toBe(0);
    await login().click();
    await expect.poll(() => nodeEl(FIND)).not.toBeNull();
  });

  it('opens at the step named in the address bar', async () => {
    history.replaceState(null, '', `?a=${encodeURIComponent('act:POST /auth/login')}&s=2`);
    await renderApp(bridgeFor(expressAuthGraph()));
    await expect.poll(() => nodeEl(FIND)?.dataset.now).toBe('true');
  });

  it('goes back to the action before with the browser Back button, and forward again', async () => {
    await renderApp(bridgeFor(expressAuthGraph()));
    const current = () => new URLSearchParams(location.search).get('a');
    await login().click();
    await userEvent.keyboard('j');
    await page.getByRole('button', { name: /\/auth\/logout/ }).click();
    await expect.poll(current).toBe('act:POST /auth/logout');

    history.back();
    await expect.poll(current).toBe('act:POST /auth/login');
    await expect.element(page.getByText('step 1 / 5')).toBeVisible();

    history.forward();
    await expect.poll(current).toBe('act:POST /auth/logout');
    await expect.poll(() => nodeEl(FIND)).toBeNull();
  });

  it('shows the whole name of a node on hover', async () => {
    await renderApp(bridgeFor(expressAuthGraph()));
    await login().click();
    await expect.poll(() => nodeEl(FIND)?.title).toBe('findByEmail\nsrc/repo/users.js');
  });

  it('ignores a step past the end of the path', async () => {
    history.replaceState(null, '', `?a=${encodeURIComponent('act:POST /auth/login')}&s=99`);
    await renderApp(bridgeFor(expressAuthGraph()));
    await expect.poll(() => nodeEl('pkg:jsonwebtoken#sign')?.dataset.now).toBe('true');
  });

  it('clears the picked node on the first Escape and the action on the second', async () => {
    await renderApp(bridgeFor(expressAuthGraph()));
    await login().click();
    await expect.poll(() => nodeEl(FIND)).not.toBeNull();
    nodeEl(FIND)?.click();
    await expect.poll(() => nodeEl(FIND)?.dataset.selected).toBe('true');

    await userEvent.keyboard('{Escape}');
    await expect.poll(() => nodeEl(FIND)?.dataset.selected).toBe('false');
    expect(nodeEl(FIND)).not.toBeNull();

    await userEvent.keyboard('{Escape}');
    await expect.element(page.getByText('Pick an action to light its path.')).toBeVisible();
    expect(document.querySelectorAll('[data-node-id]').length).toBe(0);
  });
});
