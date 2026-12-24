import { createMemoryBridge } from '@clario/host-bridge';
import type { CgraphDocument } from '@clario/schema';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { page, userEvent } from 'vitest/browser';
import { render } from 'vitest-browser-react';
import { loadLayout } from '../../src/canvas/layout-cache.ts';
import { Canvas } from '../../src/shell/canvas.tsx';
import { StoreProvider } from '../../src/state/context.tsx';
import { createViewerStore } from '../../src/state/store.ts';
import '../../src/styles.css';
import { expressAuthGraph, repeatedCallGraph } from '../fixtures/graphs.ts';

const LOGIN = 'act:POST /auth/login';
const ROUTE = "src/routes/auth.js#router.post('/auth/login')$0";
const SERVICE = 'src/services/auth.js#AuthService.login';
const FIND = 'src/repo/users.js#findByEmail';
const LOGGER = 'src/lib/logger.js#log';
const EDGE_TO_SERVICE = `${ROUTE}->${SERVICE}`;

const nodeEl = (id: string) => document.querySelector<HTMLElement>(`[data-node-id="${id}"]`);
const edgeEl = (from: string, to: string) =>
  [...document.querySelectorAll<SVGPathElement>('[data-edge-id]')].find(
    (el) => el.dataset.edgeFrom === from && el.dataset.edgeTo === to,
  );
const packets = () => document.querySelectorAll('[data-packet]');
const viewport = () => document.querySelector<HTMLElement>('[data-viewport]');
const scaleOf = () => Number(/scale\(([\d.]+)\)/.exec(viewport()?.style.transform ?? '')?.[1]);

async function mount(
  options: {
    action?: string | null;
    step?: number;
    loader?: typeof loadLayout;
    graph?: CgraphDocument;
  } = {},
) {
  const store = createViewerStore();
  await store
    .getState()
    .loadGraph(createMemoryBridge({ graph: options.graph ?? expressAuthGraph() }));
  const { action = LOGIN, step = 0 } = options;
  store.getState().selectAction(action);
  store.getState().setStep(step);
  await render(
    <div
      style={{
        display: 'grid',
        gridTemplateColumns: '0 1fr',
        gridTemplateRows: '0 1fr',
        height: '100vh',
      }}
    >
      <StoreProvider store={store}>
        <Canvas {...(options.loader ? { loader: options.loader } : {})} />
      </StoreProvider>
    </div>,
  );
  return store;
}

const settled = () => expect.poll(() => nodeEl(ROUTE)).not.toBeNull();

/** One entry per animation frame while a packet is on screen. */
function recordPackets(ms: number) {
  return new Promise<{ x: number; y: number; opacity: number; count: number }[]>((resolve) => {
    const frames: { x: number; y: number; opacity: number; count: number }[] = [];
    const start = performance.now();
    const tick = () => {
      const dot = document.querySelector<SVGGraphicsElement>('[data-packet]');
      const rect = dot?.getBoundingClientRect();
      if (dot && rect) {
        frames.push({
          x: Number(dot.getAttribute('cx')),
          y: Number(dot.getAttribute('cy')),
          opacity: Number(getComputedStyle(dot).opacity),
          count: packets().length,
        });
      }
      if (performance.now() - start < ms) requestAnimationFrame(tick);
      else resolve(frames);
    };
    requestAnimationFrame(tick);
  });
}

const realMatchMedia = window.matchMedia;
const reduceMotion = (reduce: boolean) => {
  window.matchMedia = ((query: string) => ({
    matches: reduce && query.includes('prefers-reduced-motion'),
    media: query,
    addEventListener: () => {},
    removeEventListener: () => {},
    addListener: () => {},
    removeListener: () => {},
    onchange: null,
    dispatchEvent: () => false,
  })) as typeof window.matchMedia;
};

beforeEach(async () => {
  await page.viewport(1440, 900);
  reduceMotion(false);
});
afterEach(() => {
  window.matchMedia = realMatchMedia;
});

describe('canvas without an action', () => {
  it('asks for an action to be picked', async () => {
    await mount({ action: null });
    await expect.element(page.getByText(/Pick an action/)).toBeVisible();
    expect(document.querySelectorAll('[data-node-id]').length).toBe(0);
  });
});

describe('node cards', () => {
  it('shows the node name on line one and its owner on line two', async () => {
    await mount();
    await settled();
    const service = nodeEl(SERVICE);
    expect(service?.querySelector('[data-name]')?.textContent).toBe('login');
    expect(service?.querySelector('[data-line="owner"]')?.textContent).toBe('AuthService');
    expect(nodeEl('pkg:bcrypt#compare')?.querySelector('[data-line="owner"]')?.textContent).toBe(
      'bcrypt',
    );
  });

  it('names the entry after its action and gives it no step number', async () => {
    await mount();
    await settled();
    const entry = nodeEl(ROUTE);
    expect(entry?.querySelector('[data-name]')?.textContent).toBe('POST /auth/login');
    expect(entry?.querySelector('[data-step]')).toBeNull();
  });

  it('puts the step number at the end of line one', async () => {
    await mount();
    await settled();
    const badge = (id: string) => nodeEl(id)?.querySelector('[data-step]')?.textContent;
    expect(badge(SERVICE)).toBe('1');
    expect(badge(FIND)).toBe('2');
    expect(badge('pkg:jsonwebtoken#sign')).toBe('5');
    const line = nodeEl(SERVICE)?.querySelector('[data-line="name"]');
    expect(line?.lastElementChild?.hasAttribute('data-step')).toBe(true);
  });

  it('shows a kind icon inline before the name', async () => {
    await mount();
    await settled();
    const icon = nodeEl(SERVICE)?.querySelector('[data-line="name"] svg[data-kind]');
    expect(icon?.getAttribute('data-kind')).toBe('method');
    expect(
      nodeEl('pkg:bcrypt#compare')?.querySelector('svg[data-kind]')?.getAttribute('data-kind'),
    ).toBe('external');
  });

  it('never lets two cards overlap', async () => {
    await mount();
    await settled();
    const rects = [...document.querySelectorAll('[data-node-id]')].map((el) =>
      el.getBoundingClientRect(),
    );
    for (const [i, a] of rects.entries()) {
      for (const b of rects.slice(i + 1)) {
        const apart =
          a.right <= b.left || b.right <= a.left || a.bottom <= b.top || b.bottom <= a.top;
        expect(apart).toBe(true);
      }
    }
  });

  it('puts a callee in the column right after its caller', async () => {
    await mount();
    await settled();
    const left = (id: string) => nodeEl(id)?.getBoundingClientRect().left ?? 0;
    const col = (id: string) => nodeEl(id)?.dataset.column;
    expect(Number(col(SERVICE))).toBe(Number(col(ROUTE)) + 1);
    expect(col(FIND)).toBe(col('pkg:bcrypt#compare'));
    expect(left(SERVICE)).toBeGreaterThan(left(ROUTE));
    expect(left(FIND)).toBeGreaterThan(left(SERVICE));
  });
});

describe('node states', () => {
  it('lights the entry and leaves the rest of the path ahead at step 0', async () => {
    await mount();
    await settled();
    expect(nodeEl(ROUTE)?.dataset.tone).toBe('lit');
    expect(nodeEl(ROUTE)?.dataset.now).toBe('true');
    expect(nodeEl(SERVICE)?.dataset.tone).toBe('ahead');
  });

  it('lights nodes up to the step and marks the one the path is on', async () => {
    await mount({ step: 2 });
    await settled();
    expect(nodeEl(SERVICE)?.dataset.tone).toBe('lit');
    expect(nodeEl(FIND)?.dataset.tone).toBe('lit');
    expect(nodeEl(FIND)?.dataset.now).toBe('true');
    expect(nodeEl(SERVICE)?.dataset.now).toBe('false');
    expect(nodeEl('pkg:bcrypt#compare')?.dataset.tone).toBe('ahead');
  });

  it('dims what is outside the action to 18%', async () => {
    await mount();
    await settled();
    const logger = nodeEl(LOGGER);
    expect(logger?.dataset.tone).toBe('out');
    expect(Number(getComputedStyle(logger as Element).opacity)).toBeCloseTo(0.18, 2);
  });

  it('marks the picked node as selected, on click', async () => {
    const store = await mount();
    await settled();
    (nodeEl(FIND) as HTMLElement).click();
    expect(store.getState().selectedNodeId).toBe(FIND);
    await expect.poll(() => nodeEl(FIND)?.dataset.selected).toBe('true');
    expect(nodeEl(SERVICE)?.dataset.selected).toBe('false');
  });
});

describe('edges', () => {
  it('draws a certain call solid, a likely one dashed and noise dotted', async () => {
    await mount();
    await settled();
    expect(edgeEl(SERVICE, FIND)?.getAttribute('stroke-dasharray')).toBe('none');
    expect(edgeEl(ROUTE, SERVICE)?.getAttribute('stroke-dasharray')).toBe('8 5');
    expect(edgeEl(SERVICE, LOGGER)?.getAttribute('stroke-dasharray')).toBe('1 6');
  });

  it('lights the edges up to the step and keeps later ones ahead', async () => {
    await mount({ step: 2 });
    await settled();
    expect(edgeEl(ROUTE, SERVICE)?.dataset.tone).toBe('done');
    expect(edgeEl(SERVICE, FIND)?.dataset.tone).toBe('done');
    expect(edgeEl(SERVICE, 'pkg:bcrypt#compare')?.dataset.tone).toBe('ahead');
    expect(edgeEl(SERVICE, LOGGER)?.dataset.tone).toBe('out');
  });

  it('keeps every edge out from behind every card', async () => {
    await mount();
    await settled();
    const cards = [...document.querySelectorAll<HTMLElement>('[data-node-id]')];
    for (const path of document.querySelectorAll<SVGPathElement>('[data-edge-id]')) {
      const length = path.getTotalLength();
      for (let at = 0; at <= length; at += 2) {
        const p = path.getPointAtLength(at);
        const screen = path.getScreenCTM();
        if (!screen) continue;
        const x = p.x * screen.a + screen.e;
        const y = p.y * screen.d + screen.f;
        for (const card of cards) {
          if (
            card.dataset.nodeId === path.dataset.edgeFrom ||
            card.dataset.nodeId === path.dataset.edgeTo
          ) {
            continue;
          }
          const r = card.getBoundingClientRect();
          const inside = x > r.left + 2 && x < r.right - 2 && y > r.top + 2 && y < r.bottom - 2;
          expect(inside).toBe(false);
        }
      }
    }
  });

  it('carries no argument text on the edge', async () => {
    await mount({ step: 3 });
    await settled();
    expect(document.querySelector('svg text')).toBeNull();
  });
});

describe('packet', () => {
  it('shows no packet at rest', async () => {
    await mount({ step: 2 });
    await settled();
    await new Promise((r) => setTimeout(r, 120));
    expect(packets().length).toBe(0);
  });

  it('sends exactly one packet along the edge of the new step, then removes it', async () => {
    const store = await mount();
    await settled();
    const recorded = recordPackets(1200);
    store.getState().setStep(1);
    const frames = await recorded;

    expect(frames.length).toBeGreaterThan(5);
    expect(Math.max(...frames.map((f) => f.count))).toBe(1);
    expect(packets().length).toBe(0);

    const path = edgeEl(ROUTE, SERVICE) as SVGPathElement;
    const start = path.getPointAtLength(0);
    const end = path.getPointAtLength(path.getTotalLength());
    const first = frames[0] as { x: number; y: number };
    const last = frames.at(-1) as { x: number; y: number };
    const gap = (a: { x: number; y: number }, b: { x: number; y: number }) =>
      Math.hypot(a.x - b.x, a.y - b.y);
    expect(gap(first, start)).toBeLessThan(path.getTotalLength() * 0.25);
    expect(gap(last, end)).toBeLessThan(path.getTotalLength() * 0.25);
  });

  it('fades in at the start and out at the end, full strength between', async () => {
    const store = await mount();
    await settled();
    const recorded = recordPackets(1200);
    store.getState().setStep(1);
    const frames = await recorded;
    const opacities = frames.map((f) => f.opacity);
    expect(opacities[0]).toBeLessThan(0.6);
    expect(Math.max(...opacities)).toBe(1);
    expect(opacities.at(-1)).toBeLessThan(0.6);
  });

  it('keeps to the drawn route, stepping around a corner', async () => {
    const store = await mount({ step: 1 });
    await settled();
    const recorded = recordPackets(1200);
    store.getState().setStep(2);
    const frames = await recorded;
    const path = edgeEl(SERVICE, FIND) as SVGPathElement;
    const total = path.getTotalLength();
    const samples = Array.from({ length: 400 }, (_, i) => path.getPointAtLength((i / 399) * total));
    for (const f of frames) {
      const nearest = Math.min(...samples.map((s) => Math.hypot(s.x - f.x, s.y - f.y)));
      expect(nearest).toBeLessThan(4);
    }
  });

  it('sends no packet when the step jumps or goes back', async () => {
    const store = await mount({ step: 1 });
    await settled();
    store.getState().setStep(4);
    await new Promise((r) => setTimeout(r, 150));
    expect(packets().length).toBe(0);
    store.getState().setStep(3);
    await new Promise((r) => setTimeout(r, 150));
    expect(packets().length).toBe(0);
  });

  it('sends no packet under reduced motion, but still lights the step', async () => {
    reduceMotion(true);
    const store = await mount();
    await settled();
    store.getState().setStep(1);
    await new Promise((r) => setTimeout(r, 150));
    expect(packets().length).toBe(0);
    expect(nodeEl(SERVICE)?.dataset.tone).toBe('lit');
  });
});

describe('fit and zoom', () => {
  const pane = () => (document.querySelector('main') as HTMLElement).getBoundingClientRect();

  it('fits the whole path inside the pane on load', async () => {
    await mount();
    await settled();
    const box = pane();
    for (const el of document.querySelectorAll('[data-node-id]')) {
      const r = el.getBoundingClientRect();
      expect(r.left).toBeGreaterThanOrEqual(box.left);
      expect(r.right).toBeLessThanOrEqual(box.right);
      expect(r.top).toBeGreaterThanOrEqual(box.top);
      expect(r.bottom).toBeLessThanOrEqual(box.bottom);
    }
  });

  it('fits on a narrow screen by shrinking, not by clipping', async () => {
    await page.viewport(400, 900);
    await mount();
    await settled();
    expect(scaleOf()).toBeLessThan(1);
    const box = pane();
    for (const el of document.querySelectorAll('[data-node-id]')) {
      const r = el.getBoundingClientRect();
      expect(r.right).toBeLessThanOrEqual(box.right + 0.5);
      expect(r.left).toBeGreaterThanOrEqual(box.left - 0.5);
    }
  });

  it('refits when the pane is resized, until the user moves the view', async () => {
    await mount();
    await settled();
    expect(scaleOf()).toBe(1);
    await page.viewport(400, 900);
    await expect.poll(scaleOf).toBeLessThan(1);
    await page.getByRole('button', { name: 'Zoom in' }).click();
    const manual = scaleOf();
    await page.viewport(700, 900);
    await new Promise((r) => setTimeout(r, 200));
    expect(scaleOf()).toBe(manual);
  });

  it('zooms with the buttons and returns with Fit', async () => {
    await mount();
    await settled();
    const fitted = scaleOf();
    await page.getByRole('button', { name: 'Zoom in' }).click();
    expect(scaleOf()).toBeGreaterThan(fitted);
    await page.getByRole('button', { name: 'Zoom out' }).click();
    await page.getByRole('button', { name: 'Zoom out' }).click();
    expect(scaleOf()).toBeLessThan(fitted);
    await page.getByRole('button', { name: 'Fit to screen' }).click();
    expect(scaleOf()).toBeCloseTo(fitted, 5);
  });

  it('zooms with the wheel around the cursor', async () => {
    await mount();
    await settled();
    const before = scaleOf();
    const main = document.querySelector('main') as HTMLElement;
    main.dispatchEvent(
      new WheelEvent('wheel', {
        deltaY: -120,
        clientX: 600,
        clientY: 400,
        bubbles: true,
        cancelable: true,
      }),
    );
    await expect.poll(scaleOf).toBeGreaterThan(before);
  });

  it('pans when the background is dragged', async () => {
    await mount();
    await settled();
    const main = document.querySelector('main') as HTMLElement;
    const before = viewport()?.getBoundingClientRect();
    const fire = (type: string, x: number, y: number) =>
      main.dispatchEvent(
        new PointerEvent(type, {
          clientX: x,
          clientY: y,
          pointerId: 1,
          button: 0,
          buttons: 1,
          bubbles: true,
        }),
      );
    fire('pointerdown', 700, 700);
    fire('pointermove', 760, 730);
    fire('pointerup', 760, 730);
    await expect
      .poll(() => (viewport()?.getBoundingClientRect().left ?? 0) - (before?.left ?? 0))
      .toBeCloseTo(60, 0);
    expect((viewport()?.getBoundingClientRect().top ?? 0) - (before?.top ?? 0)).toBeCloseTo(30, 0);
  });

  it('refits for a different action', async () => {
    const store = await mount();
    await settled();
    await page.getByRole('button', { name: 'Zoom in' }).click();
    store.getState().selectAction('act:POST /auth/logout');
    await expect
      .poll(() => nodeEl("src/routes/auth.js#router.post('/auth/logout')$0"))
      .not.toBeNull();
    expect(scaleOf()).toBe(1);
  });
});

describe('when the layout fails', () => {
  const failing = (): typeof loadLayout => () => Promise.reject(new Error('worker crashed'));

  it('says so in a few words and offers to try again', async () => {
    await mount({ loader: failing() });
    await expect.element(page.getByText("Couldn't lay out this path.")).toBeVisible();
    await expect.element(page.getByRole('button', { name: 'Try again' })).toBeVisible();
    expect(document.querySelectorAll('[data-node-id]').length).toBe(0);
  });

  it('draws the path once a retry works', async () => {
    let attempts = 0;
    const flaky: typeof loadLayout = (index, action) =>
      ++attempts === 1 ? Promise.reject(new Error('worker crashed')) : loadLayout(index, action);
    await mount({ loader: flaky });
    await page.getByRole('button', { name: 'Try again' }).click();
    await settled();
    expect(attempts).toBe(2);
    expect(document.body.textContent).not.toContain("Couldn't lay out");
  });

  it('forgets the error when another action is picked', async () => {
    let fail = true;
    const sometimes: typeof loadLayout = (index, action) =>
      fail ? Promise.reject(new Error('nope')) : loadLayout(index, action);
    const store = await mount({ loader: sometimes });
    await expect.element(page.getByText("Couldn't lay out this path.")).toBeVisible();
    fail = false;
    store.getState().selectAction('act:POST /auth/logout');
    await expect
      .poll(() => nodeEl("src/routes/auth.js#router.post('/auth/logout')$0"))
      .not.toBeNull();
    expect(document.body.textContent).not.toContain("Couldn't lay out");
  });
});

describe('while the layout is loading', () => {
  it('shows a quiet note, not an empty canvas', async () => {
    const never: typeof loadLayout = () => new Promise(() => {});
    await mount({ loader: never });
    await expect.element(page.getByText('Laying out the path…')).toBeVisible();
    await expect
      .element(page.getByRole('progressbar', { name: 'Laying out the path' }))
      .toBeVisible();
  });
});

describe('legend', () => {
  it('explains solid, dashed and dotted', async () => {
    await mount();
    await settled();
    await expect.element(page.getByText('Certain')).toBeVisible();
    await expect.element(page.getByText('Likely')).toBeVisible();
    await expect.element(page.getByText('Guess or noise')).toBeVisible();
    await expect.element(page.getByText('Unknown target')).toBeVisible();
  });
});

describe('keyboard', () => {
  it('lets a node be picked with Enter', async () => {
    const store = await mount();
    await settled();
    (nodeEl(FIND) as HTMLElement).focus();
    await userEvent.keyboard('{Enter}');
    expect(store.getState().selectedNodeId).toBe(FIND);
    expect(EDGE_TO_SERVICE.length).toBeGreaterThan(0);
  });
});

describe('repeated calls', () => {
  const badges = () => [...document.querySelectorAll<SVGElement>('[data-edge-count]')];

  it('draws one arrow for calls to the same function, with how many there are', async () => {
    await mount({ graph: repeatedCallGraph() });
    await settled();
    const arrows = [...document.querySelectorAll<SVGPathElement>('[data-edge-id]')].filter(
      (el) => el.dataset.edgeFrom === SERVICE && el.dataset.edgeTo === FIND,
    );
    expect(arrows).toHaveLength(1);
    expect(badges().map((el) => el.textContent)).toEqual(['×3']);
    expect(badges()[0]?.dataset.edgeCount).toBe('3');
  });

  it('puts no badge on an arrow for a single call', async () => {
    await mount();
    await settled();
    expect(badges()).toHaveLength(0);
  });

  it('lights the shared arrow once the path reaches the call', async () => {
    await mount({ graph: repeatedCallGraph(), step: 2 });
    await settled();
    expect(edgeEl(SERVICE, FIND)?.dataset.tone).toBe('done');
  });
});

describe('merging switch', () => {
  const toFind = () =>
    [...document.querySelectorAll<SVGPathElement>('[data-edge-id]')].filter(
      (el) => el.dataset.edgeFrom === SERVICE && el.dataset.edgeTo === FIND,
    );
  const badges = () =>
    [...document.querySelectorAll('[data-edge-count]')].map((el) => el.textContent);
  const choice = (name: string) =>
    page.getByRole('radiogroup', { name: 'Merge repeated calls' }).getByRole('radio', { name });

  beforeEach(() => localStorage.clear());

  it('merges calls in a row first, and leaves a call that something separates', async () => {
    await mount({ graph: repeatedCallGraph({ separated: true }) });
    await settled();
    await expect.element(choice('In a row')).toBeChecked();
    expect(toFind()).toHaveLength(2);
    expect(badges()).toEqual(['×2']);
  });

  it('merges every call between the two functions when switched to All', async () => {
    await mount({ graph: repeatedCallGraph({ separated: true }) });
    await settled();
    await choice('All').click();
    await expect.poll(() => toFind().length).toBe(1);
    expect(badges()).toEqual(['×3']);
    await expect.element(choice('All')).toBeChecked();
  });

  it('remembers the choice', async () => {
    await mount({ graph: repeatedCallGraph({ separated: true }) });
    await settled();
    await choice('All').click();
    expect(localStorage.getItem('clario-merge')).toBe('all');
  });

  it('starts from the remembered choice', async () => {
    localStorage.setItem('clario-merge', 'all');
    await mount({ graph: repeatedCallGraph({ separated: true }) });
    await settled();
    expect(toFind()).toHaveLength(1);
  });

  it('is not offered before an action is picked', async () => {
    await mount({ action: null });
    expect(document.querySelector('[role="radiogroup"]')).toBeNull();
  });
});
