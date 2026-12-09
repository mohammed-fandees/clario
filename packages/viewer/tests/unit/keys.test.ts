import { describe, expect, it } from 'vitest';
import { keyCommand } from '../../src/state/keys.ts';

const press = (key: string, extra: Partial<Parameters<typeof keyCommand>[0]> = {}) =>
  keyCommand({
    key,
    ctrlKey: false,
    metaKey: false,
    altKey: false,
    shiftKey: false,
    target: plain(),
    ...extra,
  });

const plain = () => ({ closest: () => null });
const input = () => ({ closest: (selector: string) => (selector.includes('input') ? {} : null) });
const documentLike = {};

describe('keyCommand', () => {
  it('focuses search on Ctrl+K and Cmd+K', () => {
    expect(press('k', { ctrlKey: true })).toBe('focus-search');
    expect(press('k', { metaKey: true })).toBe('focus-search');
  });

  it('checks modifiers before the plain key, so Ctrl+K never means "previous"', () => {
    expect(press('k', { ctrlKey: true })).not.toBe('previous');
  });

  it('focuses search on / outside text fields', () => {
    expect(press('/')).toBe('focus-search');
  });

  it('lets / be typed inside a text field', () => {
    expect(press('/', { target: input() })).toBeUndefined();
  });

  it('still opens search with Ctrl+K from inside a text field', () => {
    expect(press('k', { ctrlKey: true, target: input() })).toBe('focus-search');
  });

  it('does not throw when the target is the document or not an element', () => {
    expect(() => press('/', { target: documentLike })).not.toThrow();
    expect(press('/', { target: documentLike })).toBe('focus-search');
    expect(press('/', { target: null })).toBe('focus-search');
  });

  it('ignores / with other modifiers held', () => {
    expect(press('/', { altKey: true })).toBeUndefined();
    expect(press('/', { ctrlKey: true })).toBeUndefined();
  });

  it('reports Escape', () => {
    expect(press('Escape')).toBe('escape');
    expect(press('Escape', { target: input() })).toBe('escape');
  });

  it('ignores everything else', () => {
    expect(press('a')).toBeUndefined();
  });

  it('steps with J and K, and with the arrow keys', () => {
    expect(press('j')).toBe('next');
    expect(press('k')).toBe('previous');
    expect(press('ArrowRight')).toBe('next');
    expect(press('ArrowLeft')).toBe('previous');
  });

  it('plays and pauses with Space', () => {
    expect(press(' ')).toBe('toggle-play');
  });

  it('opens the editor with O', () => {
    expect(press('o')).toBe('open-editor');
  });

  it('ignores the stepping keys while typing', () => {
    for (const key of ['j', 'k', 'o', ' ', 'ArrowLeft', 'ArrowRight']) {
      expect(press(key, { target: input() })).toBeUndefined();
    }
  });

  it('leaves Space to a focused button, link or tab, so they still activate', () => {
    const control = { closest: (selector: string) => (selector.includes('button') ? {} : null) };
    expect(press(' ', { target: control })).toBeUndefined();
  });

  it('leaves the arrow keys to a focused tab list', () => {
    const tab = { closest: (selector: string) => (selector.includes('tablist') ? {} : null) };
    expect(press('ArrowRight', { target: tab })).toBeUndefined();
  });

  it('ignores the stepping keys with a modifier held', () => {
    expect(press('j', { ctrlKey: true })).toBeUndefined();
    expect(press('o', { metaKey: true })).toBeUndefined();
    expect(press(' ', { altKey: true })).toBeUndefined();
  });

  it('takes capitals too, so Caps Lock does not break the keys', () => {
    expect(press('J')).toBe('next');
    expect(press('O')).toBe('open-editor');
  });
});
