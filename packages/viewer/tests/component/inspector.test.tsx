import { HostBridgeError } from '@clario/host-bridge';
import { beforeEach, describe, expect, it } from 'vitest';
import { page, userEvent } from 'vitest/browser';
import { expressAuthGraph, expressAuthSources, repeatedCallGraph } from '../fixtures/graphs.ts';
import { bridgeWith, renderApp } from './support.tsx';

const LOGIN = 'act:POST /auth/login';
const inspector = () => page.getByRole('complementary', { name: 'Inspector' });
const codeLines = () => [
  ...document.querySelectorAll<HTMLElement>('[aria-label="Inspector"] [data-code-line]'),
];
const opened: { file: string; line: number }[] = [];

async function open(step = 0, sources: Record<string, string> = expressAuthSources) {
  history.replaceState(null, '', `?a=${encodeURIComponent(LOGIN)}${step ? `&s=${step}` : ''}`);
  await renderApp(
    bridgeWith({ graph: expressAuthGraph(), sources, onOpen: (target) => opened.push(target) }),
  );
}

beforeEach(async () => {
  await page.viewport(1440, 900);
  history.replaceState(null, '', location.pathname);
  localStorage.clear();
  opened.length = 0;
});

describe('with no action', () => {
  it('says what it will show', async () => {
    await renderApp(bridgeWith({ graph: expressAuthGraph() }));
    await expect.element(inspector().getByText(/Pick an action to inspect/)).toBeVisible();
  });
});

describe('step tab', () => {
  it('starts on the entry: the action as its title, the parameters it gets from the request', async () => {
    await open();
    await expect
      .element(inspector().getByRole('heading', { level: 2 }))
      .toHaveTextContent('POST /auth/login');
    await expect.element(inspector().getByText('Parameters')).toBeVisible();
    await expect.element(inspector().getByText('req', { exact: true })).toBeVisible();
    await expect.element(inspector().getByText('from the request').first()).toBeVisible();
  });

  it('follows the path: the function the current step reached', async () => {
    await open(1);
    await expect
      .element(inspector().getByRole('heading', { level: 2 }))
      .toHaveTextContent('AuthService.login');
    await expect.element(inspector().getByText('src/services/auth.js:9')).toBeVisible();
    for (const chip of ['method', 'async', 'exported', 'likely']) {
      await expect.element(inspector().getByText(chip, { exact: true })).toBeVisible();
    }
  });

  it('shows what each parameter received on this path', async () => {
    await open(1);
    await expect.element(inspector().getByText('Received on this path')).toBeVisible();
    await expect.element(inspector().getByText('req.body.email')).toBeVisible();
    await expect.element(inspector().getByText('req.body.password')).toBeVisible();
  });

  it('lists the calls it makes, in order, and jumps to one when clicked', async () => {
    await open(1);
    const calls = inspector().getByRole('list', { name: 'Calls, in order' });
    await expect.element(calls.getByRole('button', { name: /findByEmail/ })).toBeVisible();
    await expect
      .poll(() => calls.getByRole('button').nth(1).element().textContent)
      .toMatch(/compare/);
    await expect.element(calls.getByRole('button', { name: /signToken/ })).toBeVisible();
    await calls.getByRole('button', { name: /compare/ }).click();
    await expect
      .element(inspector().getByRole('heading', { level: 2 }))
      .toHaveTextContent('compare');
    await expect
      .poll(() => document.querySelector('[data-selected="true"]')?.getAttribute('data-node-id'))
      .toBe('pkg:bcrypt#compare');
  });

  it('lists who calls it', async () => {
    await open(1);
    const callers = inspector().getByRole('list', { name: 'Called by' });
    await expect
      .poll(() => callers.getByRole('button').element().textContent)
      .toMatch(/POST \/auth\/login/);
  });

  it('says which call the path is on, and goes back to the caller from there', async () => {
    await open(2);
    const from = inspector().getByRole('button', { name: 'AuthService.login, line 10' });
    await expect.element(from).toBeVisible();
    await from.click();
    await expect
      .element(inspector().getByRole('heading', { level: 2 }))
      .toHaveTextContent('AuthService.login');
  });

  it('leads back to the path from a function picked elsewhere', async () => {
    await open(3);
    const service = () =>
      document.querySelector<HTMLElement>(
        '[data-node-id="src/services/auth.js#AuthService.login"]',
      );
    await expect.poll(service).not.toBeNull();
    service()?.click();
    await inspector().getByRole('button', { name: 'Back to step 3' }).click();
    await expect
      .element(inspector().getByRole('heading', { level: 2 }))
      .toHaveTextContent('compare');
  });

  it('says a value was passed as is instead of repeating its name', async () => {
    await open(2);
    await expect.element(inspector().getByText('passed as is')).toBeVisible();
  });

  it('puts the code before the list of callers', async () => {
    await open(1);
    await expect.poll(() => codeLines().length).toBeGreaterThan(0);
    const code = document.querySelector('[aria-label="Inspector"] pre') as HTMLElement;
    const callers = inspector().getByRole('list', { name: 'Called by' }).element();
    expect(code.compareDocumentPosition(callers) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it('follows a click on the canvas, and goes back to the path when the step moves', async () => {
    await open(1);
    await expect.poll(() => document.querySelector('[data-node-id]')).not.toBeNull();
    (
      document.querySelector('[data-node-id="src/repo/users.js#findByEmail"]') as HTMLElement
    ).click();
    await expect
      .element(inspector().getByRole('heading', { level: 2 }))
      .toHaveTextContent('findByEmail');
    await userEvent.keyboard('j');
    await expect
      .element(inspector().getByRole('heading', { level: 2 }))
      .toHaveTextContent('findByEmail');
    await userEvent.keyboard('j');
    await expect
      .element(inspector().getByRole('heading', { level: 2 }))
      .toHaveTextContent('compare');
  });

  it('says a package is a package, and shows no code for it', async () => {
    await open(3);
    await expect.element(inspector().getByText(/Code from the bcrypt package/)).toBeVisible();
    expect(codeLines().length).toBe(0);
    await expect
      .element(inspector().getByRole('button', { name: /Open in editor/ }))
      .not.toBeInTheDocument();
  });
});

describe('code', () => {
  it('shows the function with a line of context either side, numbered', async () => {
    await open(1);
    await expect.poll(() => codeLines().length).toBe(12);
    expect(codeLines()[0]?.dataset.codeLine).toBe('8');
    expect(codeLines().at(-1)?.dataset.codeLine).toBe('19');
  });

  it('marks the lines where it calls on, and the lines of the function itself', async () => {
    await open(1);
    await expect.poll(() => codeLines().length).toBe(12);
    const marked = (attr: 'call' | 'in') =>
      codeLines()
        .filter((line) => line.dataset[attr] === 'true')
        .map((line) => Number(line.dataset.codeLine));
    expect(marked('call')).toEqual([10, 11, 15]);
    expect(marked('in')).toEqual([9, 10, 11, 12, 13, 14, 15, 16, 17, 18]);
  });

  it('colours the code with the page palette', async () => {
    await open(1);
    await expect
      .poll(() => document.querySelector('[data-code-line] [data-token][style*="--code-"]'))
      .not.toBeNull();
  });

  it('keeps the marked lines as wide as the code when it scrolls sideways', async () => {
    const long = expressAuthSources['src/services/auth.js']?.replace(
      'const user = await findByEmail(email);',
      `const user = await findByEmail(email); // ${'x'.repeat(240)}`,
    ) as string;
    await open(1, { ...expressAuthSources, 'src/services/auth.js': long });
    await expect.poll(() => codeLines().length).toBe(12);
    const pre = document.querySelector('[aria-label="Inspector"] pre') as HTMLElement;
    expect(pre.scrollWidth).toBeGreaterThan(pre.clientWidth);
    const code = pre.querySelector('code') as HTMLElement;
    expect(getComputedStyle(code).display).toBe('inline-block');
    const call = codeLines().find((line) => line.dataset.codeLine === '11') as HTMLElement;
    expect(call.getBoundingClientRect().width).toBeGreaterThanOrEqual(pre.scrollWidth - 1);
  });

  it('says so when the code cannot be loaded', async () => {
    await open(1, {});
    await expect.element(inspector().getByText("Couldn't load this code.")).toBeVisible();
  });

  it('shows the code by itself for the entry too', async () => {
    await open(0);
    await expect.poll(() => codeLines().length).toBeGreaterThan(3);
  });
});

describe('open in editor', () => {
  it('opens the function at its first line', async () => {
    await open(1);
    await inspector()
      .getByRole('button', { name: /Open in editor/ })
      .click();
    await expect.poll(() => opened).toEqual([{ file: 'src/services/auth.js', line: 9 }]);
  });

  it('opens with O', async () => {
    await open(1);
    await expect.element(inspector().getByRole('button', { name: /Open in editor/ })).toBeVisible();
    await userEvent.keyboard('o');
    await expect.poll(() => opened.length).toBe(1);
  });

  it('says so when the editor cannot be opened', async () => {
    history.replaceState(null, '', `?a=${encodeURIComponent(LOGIN)}&s=1`);
    const bridge = bridgeWith({ graph: expressAuthGraph(), sources: expressAuthSources });
    bridge.openInEditor = async () => {
      throw new HostBridgeError('unavailable', 'no editor');
    };
    await renderApp(bridge);
    await inspector()
      .getByRole('button', { name: /Open in editor/ })
      .click();
    await expect.element(inspector().getByText("Couldn't open the editor.")).toBeVisible();
  });
});

describe('path tab', () => {
  const tab = (name: string | RegExp) => inspector().getByRole('tab', { name });
  const rows = () => inspector().getByRole('listitem');

  it('has two tabs, Step first and selected', async () => {
    await open(1);
    await expect.element(tab('Step')).toHaveAttribute('aria-selected', 'true');
    await expect.element(tab(/^Path/)).toHaveAttribute('aria-selected', 'false');
    await expect.element(tab(/^Path/)).toHaveTextContent('Path · 6');
  });

  it('lists the entry and every step with what they were called with', async () => {
    await open(1);
    await tab(/^Path/).click();
    await expect.poll(() => rows().first().element().textContent).toMatch(/POST \/auth\/login/);
    await expect.poll(() => rows().first().element().textContent).toMatch(/from the request/);
    await expect.poll(() => rows().nth(1).element().textContent).toMatch(/AuthService\.login/);
    await expect
      .poll(() => rows().nth(1).element().textContent)
      .toMatch(/await.*req\.body\.email, req\.body\.password/);
    await expect.poll(() => rows().nth(2).element().textContent).toMatch(/findByEmail/);
    await expect.poll(() => rows().nth(2).element().textContent).toMatch(/await.*email/);
    expect(await rows().all()).toHaveLength(6);
  });

  it('folds a run of the same call into one row with its count', async () => {
    history.replaceState(null, '', `?a=${encodeURIComponent(LOGIN)}`);
    await renderApp(bridgeWith({ graph: repeatedCallGraph(), sources: expressAuthSources }));
    await tab(/^Path/).click();
    expect(await rows().all()).toHaveLength(6);
    await expect.poll(() => rows().nth(2).element().textContent).toMatch(/findByEmail.*×3/);
    await expect.poll(() => rows().nth(3).element().textContent).not.toMatch(/×/);
  });

  it('marks the current row and the rows the path has passed', async () => {
    await open(2);
    await tab(/^Path/).click();
    const row = (i: number) => rows().nth(i).getByRole('button');
    await expect.element(row(2)).toHaveAttribute('aria-current', 'step');
    await expect.element(row(1)).toHaveAttribute('data-state', 'done');
    await expect.element(row(3)).toHaveAttribute('data-state', 'ahead');
  });

  it('keeps the current row in sight as the path moves', async () => {
    await open(0);
    await tab(/^Path/).click();
    const visible = () => {
      const row = document.querySelector('[aria-label="Path"] [aria-current="step"]');
      const pane = document.querySelector('[aria-label="Inspector"]');
      if (!row || !pane) return false;
      return row.getBoundingClientRect().bottom <= pane.getBoundingClientRect().bottom + 1;
    };
    const pane = () => document.querySelector('[aria-label="Inspector"]') as HTMLElement;
    // The test page doesn't bound the height the way the real page does.
    pane().style.height = '200px';
    for (let i = 0; i < 5; i++) await userEvent.keyboard('j');
    await expect.element(page.getByText('step 5 / 5')).toBeInTheDocument();
    await expect.poll(visible).toBe(true);
  });

  it('jumps the path to a row when it is clicked', async () => {
    await open(1);
    await tab(/^Path/).click();
    await rows().nth(4).getByRole('button').click();
    await expect.element(page.getByText('step 4 / 5')).toBeVisible();
  });

  it('moves between tabs with the arrow keys, without stepping the path', async () => {
    await open(1);
    (await tab('Step').element()).focus();
    await userEvent.keyboard('{ArrowRight}');
    await expect.element(tab(/^Path/)).toHaveAttribute('aria-selected', 'true');
    await expect.element(page.getByText('step 1 / 5')).toBeVisible();
    await userEvent.keyboard('{ArrowLeft}');
    await expect.element(tab('Step')).toHaveAttribute('aria-selected', 'true');
  });
});
