import { describe, expect, it } from 'vitest';
import {
  changesetText,
  failureTail,
  filesToCommit,
  needsChangeset,
  openPullRequest,
  parseSpec,
  release,
} from '../../../scripts/ship.mjs';

const SPEC = `---
title: "fix(cli): say what went wrong"
branch: fix/say-why
bump: patch
note: Errors now say what went wrong.
---

## Summary

Body with --- inside.
`;

describe('parseSpec', () => {
  it('reads the fields and keeps the rest as the pull request body', () => {
    expect(parseSpec(SPEC)).toEqual({
      title: 'fix(cli): say what went wrong',
      branch: 'fix/say-why',
      bump: 'patch',
      note: 'Errors now say what went wrong.',
      body: '## Summary\n\nBody with --- inside.\n',
    });
  });

  it('reads a file with Windows line endings', () => {
    expect(parseSpec(SPEC.replaceAll('\n', '\r\n')).body).toBe(parseSpec(SPEC).body);
  });

  it.each([
    ['no title', SPEC.replace(/title:.*\n/, ''), 'title'],
    ['an unknown field', SPEC.replace('note:', 'notes:'), 'notes'],
    ['an unknown bump', SPEC.replace('patch', 'tiny'), 'bump'],
    ['a bump without a note', SPEC.replace(/note:.*\n/, ''), 'note'],
    ['main as the branch', SPEC.replace('fix/say-why', 'main'), 'branch'],
    ['a branch that looks like an option', SPEC.replace('fix/say-why', '--force'), 'branch'],
    ['an empty body', SPEC.slice(0, SPEC.indexOf('## Summary')), 'body'],
  ])('refuses %s', (_, text, word) => {
    expect(() => parseSpec(text)).toThrow(word);
  });
});

describe('changesetText', () => {
  it('bumps the public package with the note', () => {
    expect(changesetText({ bump: 'minor', note: 'New thing.' })).toBe(
      '---\n"clario": minor\n---\n\nNew thing.\n',
    );
  });
});

describe('filesToCommit', () => {
  it('takes everything that changed, and never local tool folders', () => {
    const status = ' M README.md\0?? src/new file.ts\0?? .claude/launch.json\0 D old.ts\0';
    expect(filesToCommit(status)).toEqual(['README.md', 'src/new file.ts', 'old.ts']);
  });

  it('takes only what is staged when something is', () => {
    expect(filesToCommit('M  a.ts\0 M b.ts\0?? c.ts\0A  d.ts\0')).toEqual(['a.ts', 'd.ts']);
  });

  it('reads both names of a rename, new one first', () => {
    expect(filesToCommit('R  new.ts\0old.ts\0 M other.ts\0')).toEqual(['new.ts', 'old.ts']);
  });
});

describe('failureTail', () => {
  it('keeps the lines of the task that failed, wherever they are', () => {
    const noise = Array.from({ length: 60 }, (_, i) => `core:test: ok ${i}`).join('\n');
    const output = `clario:test: Error: boom\n${noise}\nFailed:    clario#test\n`;
    expect(failureTail(output)).toBe('clario:test: Error: boom');
  });

  it('keeps the end of the output when no task is named', () => {
    const lines = Array.from({ length: 60 }, (_, i) => `line ${i}`);
    expect(failureTail(lines.join('\n'))).toBe(lines.slice(-40).join('\n'));
  });
});

type Reply = string | Error | ((args: string[]) => string);

/** Answers commands by prefix and records every one, so a test can check what ran and in what order. */
function fakeShell(replies: Record<string, Reply>) {
  const ran: string[] = [];
  const run = (command: string, args: string[]): string => {
    const line = [command, ...args].join(' ');
    ran.push(line);
    const key = Object.keys(replies)
      .filter((prefix) => line.startsWith(prefix))
      .sort((a, b) => b.length - a.length)[0];
    const reply = key === undefined ? '' : replies[key];
    if (reply instanceof Error) throw reply;
    return typeof reply === 'function' ? reply(args) : (reply ?? '');
  };
  const indexOf = (prefix: string) => ran.findIndex((line) => line.startsWith(prefix));
  return { run, ran, indexOf };
}

const quiet = { log: () => {}, sleep: async () => {} };
const spec = parseSpec(SPEC);

const READY: Record<string, Reply> = {
  'git branch --show-current': 'fix/say-why',
  'git status': ' M packages/cli/src/run.ts\0',
  'git merge-base --is-ancestor': '',
  'git diff --name-only origin/main': 'packages/cli/src/run.ts\n.changeset/fix-say-why.md\n',
  'gh pr list --head fix/say-why': '[]',
  'gh pr create': 'https://github.com/o/r/pull/9\n',
};

const open = (replies: Record<string, Reply>, used = spec) => {
  const shell = fakeShell({ ...READY, ...replies });
  const written: Record<string, string> = {};
  const result = () =>
    openPullRequest({
      ...quiet,
      run: shell.run,
      spec: used,
      write: (file: string, text: string) => {
        written[file] = text;
      },
      exists: () => false,
    });
  return { ...shell, written, result };
};

describe('openPullRequest', () => {
  it('adds the changeset, checks, commits, pushes and opens the pull request, in that order', () => {
    const { result, written, indexOf, ran } = open({});
    expect(result()).toEqual({ number: 9, url: 'https://github.com/o/r/pull/9' });
    expect(written['.changeset/fix-say-why.md']).toContain('"clario": patch');
    const order = ['pnpm check', 'git add', 'git commit', 'git push', 'gh pr create'].map(indexOf);
    expect(order).toEqual([...order].sort((a, b) => a - b));
    expect(order[0]).toBeGreaterThan(-1);
    expect(ran.join('\n')).not.toContain('--force');
  });

  it('updates the pull request that is already open', () => {
    const { result, indexOf } = open({
      'gh pr list --head fix/say-why': '[{"number":4,"url":"https://github.com/o/r/pull/4"}]',
    });
    expect(result().number).toBe(4);
    expect(indexOf('gh pr edit 4')).toBeGreaterThan(-1);
    expect(indexOf('gh pr create')).toBe(-1);
  });

  it('starts the branch from main', () => {
    const { result, ran } = open({ 'git branch --show-current': 'main' });
    result();
    expect(ran).toContain('git switch -c fix/say-why');
  });

  it('refuses to ship another branch than the one the file names', () => {
    const { result, indexOf } = open({ 'git branch --show-current': 'feat/other' });
    expect(result).toThrow('feat/other');
    expect(indexOf('git commit')).toBe(-1);
  });

  it('commits and pushes nothing when a check fails', () => {
    const { result, indexOf } = open({ 'pnpm check': new Error('1 test failed') });
    expect(result).toThrow('1 test failed');
    expect(indexOf('git commit')).toBe(-1);
    expect(indexOf('git push')).toBe(-1);
  });

  it('stops when main has moved on, since the merge would be refused', () => {
    const { result } = open({ 'git merge-base --is-ancestor': new Error('exit 1') });
    expect(result).toThrow('origin/main');
  });

  it('refuses a package change with no changeset', () => {
    const text = SPEC.replace('bump: patch', 'bump: none').replace(/note:.*\n/, '');
    const { result } = open(
      { 'git diff --name-only origin/main': 'packages/cli/src/run.ts\n' },
      parseSpec(text),
    );
    expect(result).toThrow('changeset');
  });
});

describe('needsChangeset', () => {
  it('is for what a package ships, not for its tests and tool settings', () => {
    expect(needsChangeset('packages/cli/src/run.ts')).toBe(true);
    expect(needsChangeset('packages/cli/README.md')).toBe(true);
    expect(needsChangeset('packages/cli/tests/run.test.ts')).toBe(false);
    expect(needsChangeset('packages/cli/e2e/viewer.spec.ts')).toBe(false);
    expect(needsChangeset('packages/viewer/vitest.config.ts')).toBe(false);
    expect(needsChangeset('docs/SCHEMA.md')).toBe(false);
  });
});

describe('release', () => {
  const merged = { 'gh pr view 9': '{"title":"fix: x","headRefOid":"aaa","state":"OPEN"}' };
  const replies: Record<string, Reply> = {
    ...merged,
    'gh pr view 9 --json mergeCommit': 'm1',
    'gh pr view 10 --json title':
      '{"title":"chore: version packages","headRefOid":"bbb","state":"OPEN"}',
    'gh pr view 10 --json mergeCommit': 'm2',
    'gh run list': '[{"databaseId":7}]',
    'gh pr list --head changeset-release/main': '[{"number":10,"url":"u"}]',
    'gh release list': '[{"tagName":"clario@0.6.0"}]',
    'git ls-tree': '.changeset/config.json\n.changeset/fix-say-why.md\n',
    'gh release view': '{"tagName":"clario@0.6.0","url":"https://r","targetCommitish":"m2"}',
  };

  it('merges once checks pass, then the version pull request, and reports the release', async () => {
    let listed = 0;
    const shell = fakeShell({
      ...replies,
      'gh release list': () =>
        listed++ === 0 ? '[{"tagName":"clario@0.5.3"}]' : '[{"tagName":"clario@0.6.0"}]',
    });
    const result = await release({ ...quiet, run: shell.run, pr: 9 });
    expect(result).toEqual({ tag: 'clario@0.6.0' });
    expect(shell.indexOf('gh pr checks 9')).toBeLessThan(shell.indexOf('gh pr merge 9'));
    expect(shell.indexOf('gh pr reopen 10')).toBeLessThan(shell.indexOf('gh pr checks 10'));
    expect(shell.indexOf('gh pr checks 10')).toBeLessThan(shell.indexOf('gh pr merge 10'));
    expect(shell.ran.find((line) => line.startsWith('gh pr merge 9'))).toContain(
      '--match-head-commit aaa',
    );
    expect(shell.ran.join('\n')).not.toContain('--admin');
  });

  it('merges nothing when a check fails', async () => {
    const shell = fakeShell({ ...replies, 'gh pr checks 9': new Error('Verify failed') });
    await expect(release({ ...quiet, run: shell.run, pr: 9 })).rejects.toThrow('Verify failed');
    expect(shell.indexOf('gh pr merge')).toBe(-1);
  });

  it('waits for checks that have not been reported yet', async () => {
    let asked = 0;
    const shell = fakeShell({
      ...replies,
      'gh pr checks 9': () => {
        if (asked++ < 2) throw new Error('no checks reported on the branch');
        return '';
      },
      'git ls-tree': '.changeset/config.json\n',
    });
    await release({ ...quiet, run: shell.run, pr: 9 });
    expect(shell.indexOf('gh pr merge 9')).toBeGreaterThan(-1);
  });

  it('stops after the merge when there is nothing to publish', async () => {
    const shell = fakeShell({ ...replies, 'git ls-tree': '.changeset/config.json\n' });
    expect(await release({ ...quiet, run: shell.run, pr: 9 })).toEqual({ tag: null });
    expect(shell.indexOf('gh pr merge 10')).toBe(-1);
  });

  it('fails when the workflow ended without a new release', async () => {
    const shell = fakeShell(replies);
    await expect(release({ ...quiet, run: shell.run, pr: 9 })).rejects.toThrow('no new release');
  });
});
