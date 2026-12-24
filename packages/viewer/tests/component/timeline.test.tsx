import { beforeEach, describe, expect, it } from 'vitest';
import { page, userEvent } from 'vitest/browser';
import { expressAuthGraph, repeatedCallGraph } from '../fixtures/graphs.ts';
import { bridgeFor, renderApp } from './support.tsx';

const LOGIN = 'act:POST /auth/login';
const timeline = () => page.getByRole('region', { name: 'Timeline' });
const control = (name: string) => timeline().getByRole('button', { name });
const count = () => timeline().getByText(/step \d+ \/ \d+|No path yet/);
const ticks = () => [
  ...document.querySelectorAll<HTMLElement>('[aria-label="Timeline"] [data-tick]'),
];
const stepParam = () => new URLSearchParams(location.search).get('s');

async function open(step = 0, action = LOGIN, steps = 5) {
  history.replaceState(null, '', `?a=${encodeURIComponent(action)}${step ? `&s=${step}` : ''}`);
  await renderApp(bridgeFor(expressAuthGraph()));
  await expect.element(count()).toHaveTextContent(`step ${step} / ${steps}`);
}

beforeEach(async () => {
  await page.viewport(1440, 900);
  history.replaceState(null, '', location.pathname);
  localStorage.clear();
});

describe('with no action', () => {
  it('says there is no path, and the controls wait', async () => {
    await renderApp(bridgeFor(expressAuthGraph()));
    await expect.element(count()).toHaveTextContent('No path yet');
    for (const name of ['Previous step', 'Play', 'Next step']) {
      await expect.element(control(name)).toBeDisabled();
    }
  });
});

describe('stepping', () => {
  it('shows where the path is', async () => {
    await open(2);
    await expect.element(count()).toHaveTextContent('step 2 / 5');
  });

  it('moves with Next and Previous', async () => {
    await open();
    await control('Next step').click();
    await expect.element(count()).toHaveTextContent('step 1 / 5');
    await control('Next step').click();
    await control('Previous step').click();
    await expect.element(count()).toHaveTextContent('step 1 / 5');
  });

  it('disables Previous at the entry', async () => {
    await open();
    await expect.element(control('Previous step')).toBeDisabled();
    await expect.element(control('Next step')).toBeEnabled();
  });

  it('disables Next on the last step', async () => {
    await open(5);
    await expect.element(control('Next step')).toBeDisabled();
    await expect.element(control('Previous step')).toBeEnabled();
  });

  it('keeps the step in the address bar', async () => {
    await open();
    await control('Next step').click();
    await expect.poll(stepParam).toBe('1');
    await control('Previous step').click();
    await expect.poll(stepParam).toBeNull();
  });
});

describe('ticks', () => {
  it('has one for the entry and one per step', async () => {
    await open();
    expect(ticks().length).toBe(6);
  });

  it('names each tick by its step and function', async () => {
    await open();
    const names = ticks().map((tick) => tick.getAttribute('aria-label'));
    expect(names[0]).toBe('Start');
    expect(names[1]).toBe('Step 1: AuthService.login');
    expect(names[5]).toBe('Step 5: sign');
  });

  it('names the handler after its action when middleware comes first', async () => {
    await open(0, 'act:POST /auth/logout', 4);
    const names = ticks().map((tick) => tick.getAttribute('aria-label'));
    expect(names[3]).toBe('Step 3: POST /auth/logout');
  });

  it('marks the ones done and the current one', async () => {
    await open(3);
    expect(ticks().map((tick) => tick.dataset.state)).toEqual([
      'done',
      'done',
      'done',
      'current',
      'ahead',
      'ahead',
    ]);
    expect(ticks()[3]?.getAttribute('aria-current')).toBe('step');
    expect(ticks()[2]?.hasAttribute('aria-current')).toBe(false);
  });

  it('jumps to a tick when it is clicked', async () => {
    await open();
    await page.getByRole('button', { name: 'Step 4: signToken' }).click();
    await expect.element(count()).toHaveTextContent('step 4 / 5');
  });

  it('fills the rail up to the current step', async () => {
    await open(2);
    const fill = document.querySelector<HTMLElement>('[data-fill]');
    expect(fill?.style.width).toBe('40%');
  });
});

describe('playing', () => {
  it('walks the path on its own and stops on the last step', async () => {
    await open();
    await control('Playback speed').click();
    await control('Play').click();
    await expect.element(control('Pause')).toBeVisible();
    await expect.poll(() => count().element().textContent, { timeout: 6000 }).toBe('step 5 / 5');
    await expect.element(control('Play')).toBeVisible();
  });

  it('pauses where it is', async () => {
    await open();
    await control('Play').click();
    await expect.element(count()).toHaveTextContent('step 1 / 5');
    await control('Pause').click();
    await expect.element(control('Play')).toBeVisible();
    // A slow machine can be a step further by the time the click lands.
    const paused = count().element().textContent;
    await new Promise((r) => setTimeout(r, 1300));
    expect(count().element().textContent).toBe(paused);
  });

  it('starts over from the entry when played again at the end', async () => {
    await open(5);
    await control('Play').click();
    await expect.poll(() => count().element().textContent, { timeout: 3000 }).toBe('step 1 / 5');
  });

  it('is paused by Next, Previous and a tick', async () => {
    await open();
    await control('Play').click();
    await control('Next step').click();
    await expect.element(control('Play')).toBeVisible();
    await control('Play').click();
    await control('Previous step').click();
    await expect.element(control('Play')).toBeVisible();
    await control('Play').click();
    await page.getByRole('button', { name: 'Step 2: findByEmail' }).click();
    await expect.element(control('Play')).toBeVisible();
  });

  it('waits less between steps at 2x than at 1x', async () => {
    const stamps: number[] = [];
    await open();
    await control('Playback speed').click();
    await control('Play').click();
    for (const step of [1, 2, 3]) {
      await expect
        .poll(() => count().element().textContent, { timeout: 3000 })
        .toBe(`step ${step} / 5`);
      stamps.push(performance.now());
    }
    const gap = (stamps[2] ?? 0) - (stamps[1] ?? 0);
    expect(gap).toBeGreaterThan(300);
    expect(gap).toBeLessThan(700);
  });

  it('stops when another action is chosen', async () => {
    await open();
    await control('Play').click();
    await page.getByRole('button', { name: /\/auth\/logout/ }).click();
    await expect.element(control('Play')).toBeVisible();
  });
});

describe('speed', () => {
  it('cycles 1x, 2x and 0.5x', async () => {
    await open();
    const speed = control('Playback speed');
    await expect.element(speed).toHaveTextContent('1x');
    await speed.click();
    await expect.element(speed).toHaveTextContent('2x');
    await speed.click();
    await expect.element(speed).toHaveTextContent('0.5x');
    await speed.click();
    await expect.element(speed).toHaveTextContent('1x');
  });
});

describe('keys', () => {
  it('steps with J and K and the arrow keys', async () => {
    await open();
    await userEvent.keyboard('j');
    await expect.element(count()).toHaveTextContent('step 1 / 5');
    await userEvent.keyboard('{ArrowRight}');
    await expect.element(count()).toHaveTextContent('step 2 / 5');
    await userEvent.keyboard('k');
    await expect.element(count()).toHaveTextContent('step 1 / 5');
    await userEvent.keyboard('{ArrowLeft}');
    await expect.element(count()).toHaveTextContent('step 0 / 5');
  });

  it('plays and pauses with Space', async () => {
    await open();
    await userEvent.keyboard(' ');
    await expect.element(control('Pause')).toBeVisible();
    await userEvent.keyboard(' ');
    await expect.element(control('Play')).toBeVisible();
  });

  it('leaves Space to a focused button, which then presses itself', async () => {
    await open();
    (await control('Next step').element()).focus();
    await userEvent.keyboard(' ');
    await expect.element(count()).toHaveTextContent('step 1 / 5');
    await expect.element(control('Play')).toBeVisible();
  });

  it('does not step while typing in search', async () => {
    await open();
    await page.getByRole('searchbox', { name: 'Find an action or function' }).fill('jk o');
    await expect.element(count()).toHaveTextContent('step 0 / 5');
  });
});

describe('repeated calls', () => {
  it('shows a run of the same call as one step with its count', async () => {
    history.replaceState(null, '', `?a=${encodeURIComponent(LOGIN)}`);
    await renderApp(bridgeFor(repeatedCallGraph()));
    await expect.element(count()).toHaveTextContent('step 0 / 5');
    expect(ticks().map((tick) => tick.getAttribute('aria-label'))).toEqual([
      'Start',
      'Step 1: AuthService.login',
      'Step 2: findByEmail ×3',
      'Step 3: compare',
      'Step 4: signToken',
      'Step 5: sign',
    ]);
  });
});
