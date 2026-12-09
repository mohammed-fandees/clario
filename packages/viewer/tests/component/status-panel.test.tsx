import { afterEach, describe, expect, it, vi } from 'vitest';
import { page } from 'vitest/browser';
import { render } from 'vitest-browser-react';
import type { LoadError } from '../../src/data/load-error.ts';
import { ErrorPanel } from '../../src/shell/status-panel.tsx';
import '../../src/styles.css';

const error = (hint: string): LoadError => ({ kind: 'unknown', title: 'Oops', hint, issues: [] });

afterEach(() => vi.restoreAllMocks());

describe('ErrorPanel hint', () => {
  it('renders the same code span twice without a duplicate key', async () => {
    const warn = vi.spyOn(console, 'error').mockImplementation(() => {});
    await render(
      <ErrorPanel
        error={error('Run `clario scan`, then `clario scan` again.')}
        onRetry={() => {}}
      />,
    );
    await expect.element(page.getByRole('alert')).toBeVisible();
    const keyWarnings = warn.mock.calls.filter((call) => String(call[0]).includes('same key'));
    expect(keyWarnings).toEqual([]);
  });
});
