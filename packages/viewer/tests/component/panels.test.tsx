import { beforeEach, describe, expect, it } from 'vitest';
import { page, userEvent } from 'vitest/browser';
import { expressAuthGraph } from '../fixtures/graphs.ts';
import { bridgeFor, renderApp } from './support.tsx';

const handle = (name: string) => page.getByRole('separator', { name });
const widthOf = (name: string) =>
  Math.round(page.getByRole('complementary', { name }).element().getBoundingClientRect().width);

function drag(name: string, by: number) {
  const el = handle(name).element();
  const { x, y } = el.getBoundingClientRect();
  const at = (clientX: number) => ({ clientX, clientY: y + 100, bubbles: true, pointerId: 1 });
  el.dispatchEvent(new PointerEvent('pointerdown', { ...at(x), button: 0 }));
  window.dispatchEvent(new PointerEvent('pointermove', at(x + by)));
  window.dispatchEvent(new PointerEvent('pointerup', at(x + by)));
}

beforeEach(async () => {
  await page.viewport(1440, 900);
  history.replaceState(null, '', location.pathname);
  localStorage.clear();
});

describe('panel widths', () => {
  it('drags the inspector wider and narrower', async () => {
    await renderApp(bridgeFor(expressAuthGraph()));
    await expect.element(handle('Resize the inspector')).toBeVisible();
    expect(widthOf('Inspector')).toBe(340);
    drag('Resize the inspector', -160);
    await expect.poll(() => widthOf('Inspector')).toBe(500);
    drag('Resize the inspector', 100);
    await expect.poll(() => widthOf('Inspector')).toBe(400);
  });

  it('drags the sidebar too', async () => {
    await renderApp(bridgeFor(expressAuthGraph()));
    await expect.element(handle('Resize the sidebar')).toBeVisible();
    drag('Resize the sidebar', 60);
    await expect.poll(() => widthOf('Features and actions')).toBe(308);
  });

  it('stops at a width that is still usable, and leaves room for the map', async () => {
    await renderApp(bridgeFor(expressAuthGraph()));
    await expect.element(handle('Resize the inspector')).toBeVisible();
    drag('Resize the inspector', 900);
    await expect.poll(() => widthOf('Inspector')).toBe(240);
    drag('Resize the inspector', -2000);
    await expect.poll(() => widthOf('Inspector')).toBe(720);
  });

  it('remembers the width, and a double click brings the first one back', async () => {
    const first = await renderApp(bridgeFor(expressAuthGraph()));
    await expect.element(handle('Resize the inspector')).toBeVisible();
    drag('Resize the inspector', -100);
    await expect.poll(() => widthOf('Inspector')).toBe(440);
    await first.unmount();
    await renderApp(bridgeFor(expressAuthGraph()));
    await expect.poll(() => widthOf('Inspector')).toBe(440);
    await handle('Resize the inspector').dblClick();
    await expect.poll(() => widthOf('Inspector')).toBe(340);
  });

  it('moves with the arrow keys, without stepping the path', async () => {
    history.replaceState(null, '', `?a=${encodeURIComponent('act:POST /auth/login')}`);
    await renderApp(bridgeFor(expressAuthGraph()));
    await expect.element(page.getByText('step 0 / 5')).toBeVisible();
    (handle('Resize the inspector').element() as HTMLElement).focus();
    await userEvent.keyboard('{ArrowLeft}');
    await expect.poll(() => widthOf('Inspector')).toBe(356);
    await expect.element(page.getByText('step 0 / 5')).toBeVisible();
  });
});
