import { beforeEach, describe, expect, it } from 'vitest';
import { page } from 'vitest/browser';
import { expressAuthGraph } from '../fixtures/graphs.ts';
import { bridgeFor, renderApp } from './support.tsx';

beforeEach(async () => {
  await page.viewport(1440, 900);
  history.replaceState(null, '', location.pathname);
  localStorage.clear();
});

describe('scrollbars', () => {
  it('are slim, with no arrows and no track, in every panel that scrolls', async () => {
    await renderApp(bridgeFor(expressAuthGraph()));
    await expect.element(page.getByRole('complementary', { name: 'Inspector' })).toBeVisible();
    const part = (el: Element, name: string) => getComputedStyle(el, `::-webkit-scrollbar${name}`);
    for (const selector of ['nav[aria-label="Features"]', '[aria-label="Inspector"]']) {
      const el = document.querySelector(selector) as Element;
      expect(part(el, '').width).toBe('10px');
      expect(part(el, '-button').display).toBe('none');
      expect(part(el, '-track').backgroundColor).toBe('rgba(0, 0, 0, 0)');
      expect(part(el, '-thumb').borderRadius).toBe('999px');
    }
  });
});
