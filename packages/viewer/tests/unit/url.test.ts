import { describe, expect, it } from 'vitest';
import {
  actionFromSearch,
  searchWithAction,
  searchWithStep,
  stepFromSearch,
} from '../../src/state/url.ts';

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

describe('step in the url', () => {
  it('reads ?s= as a whole number', () => {
    expect(stepFromSearch('?a=x&s=3')).toBe(3);
  });

  it('is 0 without a usable value', () => {
    expect(stepFromSearch('')).toBe(0);
    expect(stepFromSearch('?s=abc')).toBe(0);
    expect(stepFromSearch('?s=-2')).toBe(0);
    expect(stepFromSearch('?s=2.5')).toBe(0);
  });

  it('writes the step and keeps other params', () => {
    expect(searchWithStep('?a=x', 4)).toBe('?a=x&s=4');
  });

  it('drops the param at step 0', () => {
    expect(searchWithStep('?a=x&s=4', 0)).toBe('?a=x');
  });

  it('drops the step together with the action', () => {
    expect(searchWithAction('?a=x&s=4&q=1', null)).toBe('?q=1');
  });
});
