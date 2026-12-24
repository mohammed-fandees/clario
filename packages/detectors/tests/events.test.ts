import type { CallSite } from '@clario/core';
import { describe, expect, it } from 'vitest';
import { events } from '../src/index.ts';
import { call, fn, graphOf, str } from './helpers.ts';

const on = (method: string, event: string, handler: string, type?: string): CallSite =>
  call({
    callee: `bus.${method}`,
    method,
    owner: 'setup',
    args: [str(event), fn(handler)],
    at: [1, 0],
    handed: [{ node: handler, argument: 1, at: [1, 20] }],
    ...(type ? { receiverType: type } : {}),
  }).site;
const emit = (event: string, type?: string): CallSite =>
  call({
    callee: 'bus.emit',
    method: 'emit',
    owner: 'signup',
    args: [str(event)],
    at: [9, 2],
    ...(type ? { receiverType: type } : {}),
  }).site;
const link = (...calls: CallSite[]) => {
  const result = events.link?.({ graph: graphOf([]), calls });
  if (!result) throw new Error('events links nothing');
  return {
    edges: result.edges.map((e) => `${e.from} ${e.kind} ${e.to} ${e.confidence} ${e.at}`),
    claims: result.claims ?? [],
  };
};

describe('events', () => {
  it('links an emit to each listener of that event, surer when the emitters share a type', () => {
    expect(link(on('on', 'a', 'h', 'Bus'), on('once', 'a', 'k'), emit('a', 'Bus')).edges).toEqual([
      'signup event h likely 9,2',
      'signup event k guess 9,2',
    ]);
  });

  it('keeps other events and emitters of another type apart', () => {
    const { edges } = link(on('on', 'a', 'h', 'Bus'), on('on', 'b', 'k'), emit('a', 'Audit'));
    expect(edges).toEqual(['setup invokes h guess 1,20', 'setup invokes k guess 1,20']);
  });

  it('claims the handler of a listener, and everything handed to a call that removes one', () => {
    const [added, removed] = [on('on', 'a', 'h'), on('off', 'a', 'h')];
    expect(link(added, removed)).toEqual({
      edges: ['setup invokes h guess 1,20'],
      claims: [{ site: added, argument: 1 }, { site: removed }],
    });
  });

  it('says nothing about names only known at runtime', () => {
    // biome-ignore lint/suspicious/noTemplateCurlyInString: how an unknown part is written.
    const name = 'user:${id}';
    expect(link(on('on', name, 'h'), emit(name))).toEqual({ edges: [], claims: [] });
  });
});
