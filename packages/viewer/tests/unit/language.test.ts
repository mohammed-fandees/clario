import { describe, expect, it } from 'vitest';
import { languageOf } from '../../src/inspector/language.ts';

describe('languageOf', () => {
  it.each([
    ['src/a.js', 'javascript'],
    ['src/a.mjs', 'javascript'],
    ['src/a.cjs', 'javascript'],
    ['src/a.jsx', 'jsx'],
    ['src/a.ts', 'typescript'],
    ['src/a.mts', 'typescript'],
    ['src/a.cts', 'typescript'],
    ['src/a.tsx', 'tsx'],
    ['SRC/A.TS', 'typescript'],
  ])('%s is %s', (file, language) => {
    expect(languageOf(file)).toBe(language);
  });

  it('is undefined for anything else, so the code shows as plain text', () => {
    expect(languageOf('a.py')).toBeUndefined();
    expect(languageOf('Makefile')).toBeUndefined();
    expect(languageOf('.js')).toBeUndefined();
  });
});
