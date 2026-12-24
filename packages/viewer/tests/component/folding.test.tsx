import { beforeEach, describe, expect, it } from 'vitest';
import { page, userEvent } from 'vitest/browser';
import { LONG, longGraph } from '../fixtures/graphs.ts';
import { bridgeFor, renderApp } from './support.tsx';

const { service, helper } = LONG;
const nodeEl = (id: string) => document.querySelector<HTMLElement>(`[data-node-id="${id}"]`);
const nodes = () => document.querySelectorAll('[data-node-id]').length;

async function open(step = 0) {
  history.replaceState(
    null,
    '',
    `?a=${encodeURIComponent(LONG.action)}${step ? `&s=${step}` : ''}`,
  );
  await renderApp(bridgeFor(longGraph()));
  await expect.poll(nodes).toBeGreaterThan(0);
}

beforeEach(async () => {
  await page.viewport(1440, 900);
  localStorage.clear();
});

describe('a long path', () => {
  it('starts folded and says how much of it shows', async () => {
    await open();
    expect(nodes()).toBe(6);
    await expect.element(page.getByText('5 of 56 steps')).toBeVisible();
    await expect.element(page.getByText('step 0 / 5')).toBeVisible();
  });

  it('opens at a size that can be read, with the start in sight', async () => {
    await open();
    const start = () => nodeEl(LONG.entry)?.getBoundingClientRect();
    await expect.poll(() => start()?.width ?? 0).toBeGreaterThan(75);
    expect(start()?.left ?? 0).toBeGreaterThanOrEqual(248);
  });

  it('opens and folds a function where it stands', async () => {
    await open();
    const top = () => Math.round(nodeEl(service(1))?.getBoundingClientRect().top ?? 0);
    const before = top();
    await page.getByRole('button', { name: 'Show 10 calls from service1' }).click();
    await expect.poll(() => nodeEl(helper(1, 9))).not.toBeNull();
    expect(Math.abs(top() - before)).toBeLessThanOrEqual(1);
    await page.getByRole('button', { name: 'Hide the calls from service1' }).click();
    await expect.poll(nodes).toBe(6);
  });

  it('opens a level at a time, and folds back', async () => {
    await open();
    await page.getByRole('button', { name: 'Open a level' }).click();
    await expect.poll(nodes).toBe(56);
    await page.getByRole('button', { name: 'Fold', exact: true }).click();
    await expect.poll(nodes).toBe(6);
  });

  it('opens a link to a hidden step at that step', async () => {
    await open(15);
    await expect.poll(() => nodeEl(helper(1, 1))?.dataset.now).toBe('true');
  });

  it('lands on the step of a link at once, and glides only when stepping', async () => {
    await open(15);
    const glides = () =>
      document.querySelector('[data-viewport]')?.classList.contains('transition-transform');
    await expect.poll(() => nodeEl(helper(1, 1))?.dataset.now).toBe('true');
    expect(glides()).toBe(false);
    await userEvent.keyboard('j');
    await expect.poll(glides).toBe(true);
  });

  it('shows in the Path list who calls whom, and opens a function from there', async () => {
    await open();
    await page.getByRole('tab', { name: /^Path/ }).click();
    const list = page.getByRole('list', { name: 'Path' });
    await list.getByRole('button', { name: 'Show 10 calls from service0' }).click();
    await expect.poll(async () => (await list.getByRole('listitem').all()).length).toBe(16);
    const depth = (i: number) =>
      list.getByRole('listitem').nth(i).element().getAttribute('data-depth');
    expect([0, 1, 2, 12].map(depth)).toEqual(['0', '1', '2', '1']);
  });

  it('swaps the ticks for a slider once they would be too small to hit', async () => {
    await open();
    expect(document.querySelectorAll('[data-tick]').length).toBe(6);
    await page.getByRole('button', { name: 'Open a level' }).click();
    const slider = page.getByRole('slider', { name: 'Step' });
    await expect.element(slider).toBeVisible();
    expect(document.querySelectorAll('[data-tick]').length).toBe(0);
    (slider.element() as HTMLElement).focus();
    await userEvent.keyboard('j');
    await expect.element(page.getByText('step 1 / 55')).toBeVisible();
    await expect.element(slider).toHaveAttribute('aria-valuetext', 'Step 1: service0');
  });

  it('keeps the zoom when a level opens, instead of shrinking everything to fit', async () => {
    await open();
    const scale = () =>
      /scale\(([\d.]+)\)/.exec(
        document.querySelector<HTMLElement>('[data-viewport]')?.style.transform ?? '',
      )?.[1];
    const before = scale();
    await page.getByRole('button', { name: 'Open a level' }).click();
    await expect.poll(nodes).toBe(56);
    expect(scale()).toBe(before);
  });

  it('keeps the current function readable when the window shrinks', async () => {
    await open(15);
    await expect.poll(() => nodeEl(helper(1, 1))?.dataset.now).toBe('true');
    await page.viewport(800, 900);
    // It is readable before the resize too, so give the new size time to take effect.
    await new Promise((done) => setTimeout(done, 500));
    await expect
      .poll(() => nodeEl(helper(1, 1))?.getBoundingClientRect().width ?? 0)
      .toBeGreaterThan(100);
  });

  it('keeps the current function in sight while stepping', async () => {
    await open();
    await page.getByRole('button', { name: 'Open a level' }).click();
    await expect.poll(nodes).toBe(56);
    const pane = page.getByRole('main').element().getBoundingClientRect();
    for (let i = 0; i < 14; i++) await userEvent.keyboard('j');
    const inSight = () => {
      const box = document.querySelector('[data-now="true"]')?.getBoundingClientRect();
      if (!box || box.width < 100) return false;
      return (
        box.left >= pane.left &&
        box.right <= pane.right &&
        box.top >= pane.top &&
        box.bottom <= pane.bottom
      );
    };
    await expect.poll(inSight).toBe(true);
  });
});
