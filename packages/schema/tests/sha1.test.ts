import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { sha1Hex } from '../src/sha1.ts';

describe('sha1Hex', () => {
  it.each([
    '',
    'abc',
    'a|b|call|3:4',
    'é✓ 日本語 😀',
    'x'.repeat(55),
    'x'.repeat(56),
    'x'.repeat(64),
    'x'.repeat(1000),
  ])('matches node:crypto for %j', (text) => {
    expect(sha1Hex(text)).toBe(createHash('sha1').update(text).digest('hex'));
  });
});
