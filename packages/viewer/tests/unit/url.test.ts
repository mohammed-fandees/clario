import { describe, expect, it } from 'vitest';
import { actionFromSearch, searchWithAction } from '../../src/state/url.ts';

describe('url state', () => {
  it('reads the selected action from ?a=', () => {
    expect(actionFromSearch('?a=act%3APOST%20%2Fauth%2Flogin')).toBe('act:POST /auth/login');
  });

  it('is null without a usable value', () => {
    expect(actionFromSearch('')).toBeNull();
    expect(actionFromSearch('?a=')).toBeNull();
  });

  it('writes the action and keeps other params', () => {
    expect(searchWithAction('?x=1', 'act:GET /orders')).toBe('?x=1&a=act%3AGET+%2Forders');
  });

  it('removes the param when nothing is selected', () => {
    expect(searchWithAction('?a=foo&x=1', null)).toBe('?x=1');
    expect(searchWithAction('?a=foo', null)).toBe('');
  });

  it('round-trips ids with spaces and slashes', () => {
    const id = 'act:POST /auth/login';
    expect(actionFromSearch(searchWithAction('', id))).toBe(id);
  });
});
