import { createMemoryBridge, type MapStatus } from '@clario/host-bridge';
import type { CgraphDocument } from '@clario/schema';
import { beforeEach, describe, expect, it } from 'vitest';
import { page, userEvent } from 'vitest/browser';
import { expressAuthGraph, expressAuthSources } from '../fixtures/graphs.ts';
import { renderApp } from './support.tsx';

const FRESH: MapStatus = { version: '1', changed: [], added: [], removed: [] };
const notice = () => page.getByRole('button', { name: /since the scan/ });

/** A project on disk: its status and map can change while the viewer is open. */
async function open(status: Partial<MapStatus> = {}, search = '') {
  const disk = { status: { ...FRESH, ...status }, graph: expressAuthGraph() as unknown };
  history.replaceState(null, '', `${location.pathname}${search}`);
  const memory = createMemoryBridge({ graph: null, sources: expressAuthSources });
  await renderApp({
    ...memory,
    loadGraph: async () => disk.graph,
    mapStatus: async () => disk.status,
  });
  await expect
    .element(page.getByRole('navigation', { name: 'Features' }).getByText('/auth/login'))
    .toBeVisible();
  return disk;
}

/** Coming back to the tab is one of the moments the viewer looks again. */
const comeBack = () => window.dispatchEvent(new Event('focus'));

beforeEach(async () => {
  await page.viewport(1440, 900);
  localStorage.clear();
});

describe('a map older than the code', () => {
  it('says nothing while the map is up to date', async () => {
    await open();
    await expect.element(notice()).not.toBeInTheDocument();
  });

  it('counts the files, and lists them with what to run', async () => {
    await open({ changed: ['src/lib/token.js'], added: ['src/new.js'], removed: ['src/old.js'] });
    await expect.element(notice()).toHaveTextContent('3 files changed since the scan');
    await notice().click();
    await expect.element(page.getByText('src/lib/token.js')).toBeVisible();
    await expect.element(page.getByText('src/new.js')).toBeVisible();
    await expect.element(page.getByText('src/old.js')).toBeVisible();
    await expect.element(page.getByText('npx clario scan')).toBeVisible();
  });

  it('notices an edit made while it is open', async () => {
    const disk = await open();
    disk.status = { ...disk.status, changed: ['src/lib/token.js'] };
    comeBack();
    await expect.element(notice()).toHaveTextContent('1 file changed since the scan');
  });

  it('warns beside code from a changed file, and only there', async () => {
    await open({ changed: ['src/services/auth.js'] }, '?a=act:POST /auth/login&s=1');
    const warning = page.getByText('This file changed after the scan, so lines may be off.');
    await expect.element(warning).toBeVisible();
    await userEvent.keyboard('j');
    await expect.element(warning).not.toBeInTheDocument();
  });
});

describe('a new scan', () => {
  const rescanned = (): CgraphDocument => {
    const doc = expressAuthGraph();
    return { ...doc, project: { ...doc.project, name: 'after-the-scan' } };
  };

  it('shows up by itself, on the same action and step', async () => {
    const disk = await open({ changed: ['src/lib/token.js'] }, '?a=act:POST /auth/login&s=2');
    await expect.element(notice()).toBeVisible();
    await expect.element(page.getByText('step 2 / 5')).toBeVisible();
    disk.graph = rescanned();
    disk.status = { ...FRESH, version: '2' };
    comeBack();
    await expect.element(page.getByText('after-the-scan')).toBeVisible();
    await expect.element(page.getByText('step 2 / 5')).toBeVisible();
    await expect.element(notice()).not.toBeInTheDocument();
  });

  it('shows a bar while the new map loads, and takes it away after', async () => {
    const memory = createMemoryBridge({ graph: null, sources: expressAuthSources });
    let version = '1';
    let release: (graph: unknown) => void = () => {};
    await renderApp({
      ...memory,
      loadGraph: () =>
        version === '1'
          ? Promise.resolve(expressAuthGraph())
          : new Promise((resolve) => {
              release = resolve;
            }),
      mapStatus: async () => ({ ...FRESH, version }),
    });
    const bar = page.getByRole('progressbar', { name: 'Loading the new map' });
    await expect
      .element(page.getByRole('navigation', { name: 'Features' }).getByText('/auth/login'))
      .toBeVisible();
    await expect.element(bar).not.toBeInTheDocument();
    version = '2';
    comeBack();
    await expect.element(bar).toBeInTheDocument();
    release(rescanned());
    await expect.element(page.getByText('after-the-scan')).toBeVisible();
    await expect.element(bar).not.toBeInTheDocument();
  });

  it('keeps the map it has when the new one is not finished, and tries again', async () => {
    const disk = await open();
    disk.graph = { half: 'written' };
    disk.status = { ...FRESH, version: '2' };
    comeBack();
    await new Promise((done) => setTimeout(done, 200));
    await expect.element(page.getByText('express-auth')).toBeVisible();
    disk.graph = rescanned();
    comeBack();
    await expect.element(page.getByText('after-the-scan')).toBeVisible();
  });
});
