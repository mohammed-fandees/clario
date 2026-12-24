import { describe, expect, it } from 'vitest';
import { EDGE_KINDS, edgeBehavior } from '../src/index.ts';

const kinds = (matches: (kind: string) => boolean) => EDGE_KINDS.filter(matches);

describe('edgeBehavior', () => {
  it('says along which edges execution moves', () => {
    const follow = (value: string) => kinds((kind) => edgeBehavior(kind).follow === value);
    expect(follow('always')).toEqual(['call', 'new', 'invokes', 'then', 'event', 'dynamic']);
    expect(follow('on-path')).toEqual(['next']);
    expect(follow('never')).toEqual(['passes']);
  });

  it('says which are written calls, which set things up, which chain and which are lost', () => {
    expect(kinds((kind) => edgeBehavior(kind).direct === true)).toEqual(['call', 'new']);
    expect(kinds((kind) => edgeBehavior(kind).registers === true)).toEqual(['invokes']);
    expect(kinds((kind) => edgeBehavior(kind).chains === true)).toEqual(['next']);
    expect(kinds((kind) => edgeBehavior(kind).lost === true)).toEqual(['dynamic']);
  });

  it('has something to say about every kind, with the event by name', () => {
    for (const kind of EDGE_KINDS) expect(edgeBehavior(kind).note()).not.toBe('');
    expect(edgeBehavior('event').note('signup')).toBe('run on the signup event');
  });

  it('follows a kind from a newer map only where a path lists it', () => {
    for (const kind of ['teleports', 'toString', 'constructor']) {
      expect(edgeBehavior(kind)).toMatchObject({ follow: 'on-path' });
    }
  });
});
