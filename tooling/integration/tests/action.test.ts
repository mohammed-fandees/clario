import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { parse } from 'yaml';
import { findComment, MARKER, upsertComment } from '../../../action/comment.mjs';
import { checkRun } from '../../../action/guard.mjs';

const root = fileURLToPath(new URL('../../../', import.meta.url));

describe('guard', () => {
  const pr = {
    PR_NUMBER: '7',
    PR_HEAD_REPO: 'acme/app',
    REPO: 'acme/app',
    BASE: 'main',
    VERSION: 'latest',
  };
  const hasRef = () => true;

  it('runs on a pull request from the same repository', () => {
    expect(checkRun({ env: pr, hasRef })).toEqual({ run: true });
  });

  it('skips, without failing, when the event is not a pull request', () => {
    const result = checkRun({ env: { ...pr, PR_NUMBER: '' }, hasRef });
    expect(result.run).toBe(false);
    expect(result.notice).toContain('not a pull request');
  });

  it('skips, without failing, on a pull request from a fork', () => {
    const result = checkRun({ env: { ...pr, PR_HEAD_REPO: 'someone/app' }, hasRef });
    expect(result.run).toBe(false);
    expect(result.notice).toContain('fork');
  });

  it('needs the base branch to be fetched', () => {
    const asked: string[] = [];
    expect(() =>
      checkRun({
        env: pr,
        hasRef: (ref) => {
          asked.push(ref);
          return false;
        },
      }),
    ).toThrow(/fetch-depth: 0/);
    expect(asked).toEqual(['origin/main']);
  });

  it.each([
    ['BASE', 'main; rm -rf /'],
    ['BASE', '--output=x'],
    ['BASE', ''],
    ['VERSION', 'latest && curl evil'],
    ['VERSION', '$(id)'],
    ['VERSION', ''],
  ])('refuses %s = %j', (name, value) => {
    expect(() => checkRun({ env: { ...pr, [name]: value }, hasRef })).toThrow(
      new RegExp(`${name === 'BASE' ? 'base' : 'version'} `, 'i'),
    );
  });

  it('accepts a branch with slashes, a tag, and a package spec', () => {
    expect(checkRun({ env: { ...pr, BASE: 'release/1.x' }, hasRef }).run).toBe(true);
    expect(checkRun({ env: { ...pr, VERSION: '0.3.0' }, hasRef }).run).toBe(true);
    expect(checkRun({ env: { ...pr, VERSION: 'file:/tmp/clario-0.3.0.tgz' }, hasRef }).run).toBe(
      true,
    );
  });

  it('does not look at the base branch when it is skipping', () => {
    const forked = { ...pr, PR_HEAD_REPO: 'x/y' };
    expect(checkRun({ env: forked, hasRef: () => false }).run).toBe(false);
  });
});

describe('findComment', () => {
  const bot = { login: 'github-actions[bot]' };
  const mine = { id: 11, user: bot, body: `${MARKER}\n## Clario impact\n` };

  it('finds the comment the bot left with the marker', () => {
    expect(findComment([{ id: 1, user: bot, body: 'hi' }, mine])).toBe(11);
  });

  it('ignores the marker in a comment from a person', () => {
    const forged = { id: 5, user: { login: 'mallory' }, body: `${MARKER}\nfake` };
    expect(findComment([forged])).toBeUndefined();
    expect(findComment([forged, mine])).toBe(11);
  });

  it('wants the marker on the first line, not quoted in a reply', () => {
    expect(findComment([{ id: 2, user: bot, body: `> ${MARKER}` }])).toBeUndefined();
    expect(findComment([{ id: 3, user: bot, body: `text\n${MARKER}` }])).toBeUndefined();
  });

  it('takes the first one when there are several', () => {
    expect(
      findComment([
        { ...mine, id: 20 },
        { ...mine, id: 21 },
      ]),
    ).toBe(20);
  });

  it('copes with comments that have no body or author', () => {
    expect(findComment([{ id: 1, user: null, body: null }, mine])).toBe(11);
  });
});

describe('upsertComment', () => {
  const bot = { login: 'github-actions[bot]' };
  const body = `${MARKER}\n## Clario impact\n\nNo functions changed, so no actions are affected.\n`;

  const fakeGh = (pages: unknown[][]) => {
    const calls: string[][] = [];
    const gh = (args: string[]): string => {
      calls.push(args);
      return args.includes('--paginate') ? JSON.stringify(pages) : '{}';
    };
    return { gh, calls };
  };

  it('creates the comment when there is none', () => {
    const { gh, calls } = fakeGh([[{ id: 1, user: bot, body: 'unrelated' }]]);
    const result = upsertComment({ gh, repo: 'acme/app', pr: '7', body, bodyFile: '/tmp/b.md' });
    expect(result).toEqual({ action: 'created' });
    expect(calls).toEqual([
      ['api', '--paginate', '--slurp', 'repos/acme/app/issues/7/comments?per_page=100'],
      ['api', '--method', 'POST', 'repos/acme/app/issues/7/comments', '-F', 'body=@/tmp/b.md'],
    ]);
  });

  it('edits its own comment, even on a later page', () => {
    const { gh, calls } = fakeGh([
      [{ id: 1, user: bot, body: 'unrelated' }],
      [{ id: 42, user: bot, body: `${MARKER}\nold` }],
    ]);
    const result = upsertComment({ gh, repo: 'acme/app', pr: '7', body, bodyFile: '/tmp/b.md' });
    expect(result).toEqual({ action: 'updated', id: 42 });
    expect(calls[1]).toEqual([
      'api',
      '--method',
      'PATCH',
      'repos/acme/app/issues/comments/42',
      '-F',
      'body=@/tmp/b.md',
    ]);
    expect(calls).toHaveLength(2);
  });

  it('refuses to post output that is not an impact comment', () => {
    const { gh, calls } = fakeGh([[]]);
    expect(() =>
      upsertComment({
        gh,
        repo: 'acme/app',
        pr: '7',
        body: '1 file changed, touching 1 function.\n',
        bodyFile: '/tmp/b.md',
      }),
    ).toThrow(/--markdown/);
    expect(calls).toEqual([]);
  });
});

describe('action.yml', () => {
  const text = readFileSync(`${root}action/action.yml`, 'utf8');
  const action = parse(text) as {
    inputs: Record<string, { default?: string; required?: boolean }>;
    runs: { using: string; steps: { uses?: string; run?: string; env?: Record<string, string> }[] };
  };

  it('is a composite action with the three inputs and their defaults', () => {
    expect(action.runs.using).toBe('composite');
    expect(Object.keys(action.inputs).sort()).toEqual(['base', 'version', 'working-directory']);
    expect(action.inputs.version?.default).toBe('latest');
    expect(action.inputs['working-directory']?.default).toBe('.');
    expect(action.inputs.base?.default).toBe('${{ github.base_ref }}');
  });

  it('uses no third-party action except setup-node on Node 22', () => {
    const used = action.runs.steps.flatMap((step) => (step.uses ? [step.uses] : []));
    expect(used).toHaveLength(1);
    expect(used[0]).toMatch(/^actions\/setup-node@v\d+$/);
    expect(text).toMatch(/node-version: 22/);
  });

  it('never puts an expression inside a run script', () => {
    const scripts = action.runs.steps.flatMap((step) => (step.run ? [step.run] : []));
    expect(scripts.length).toBeGreaterThan(0);
    for (const script of scripts) expect(script).not.toContain('${{');
  });

  it('passes every input through env and quotes it in the shell', () => {
    const impact = action.runs.steps.find((step) => step.run?.includes('impact'));
    expect(impact?.env).toMatchObject({
      BASE: '${{ inputs.base }}',
      VERSION: '${{ inputs.version }}',
    });
    expect(impact?.run).toContain('"clario@$VERSION"');
    expect(impact?.run).toContain('"origin/$BASE"');
    expect(impact?.run).toContain('--markdown');
  });
});
