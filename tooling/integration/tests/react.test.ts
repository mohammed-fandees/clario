import { readdirSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { assembleGraph, derive } from '@clario/core';
import { runPlugins } from '@clario/detectors';
import { jsAdapter } from '@clario/lang-js';
import { describe, expect, it } from 'vitest';

const root = fileURLToPath(new URL('../../../fixtures/js/detect-react/', import.meta.url));
const files = (readdirSync(join(root, 'src'), { recursive: true }) as string[])
  .filter((file) => /\.jsx?$/.test(file))
  .map((file) => `src/${file.split('\\').join('/')}`);
const result = jsAdapter.analyze({ root, files });
const { graph, entries } = runPlugins({ graph: assembleGraph(result), calls: result.calls });
const { actions, edges } = derive({ graph, entries });
const short = (id: string) => id.slice(id.indexOf('#') + 1);

const steps = (name: string) => {
  const byId = new Map(edges.map((edge) => [edge.id, edge]));
  return actions
    .find((action) => action.name === name)
    ?.steps.flatMap(({ edge }) => {
      const found = byId.get(edge);
      return found ? [`${short(found.from)} ${found.kind} ${short(found.to)}`] : [];
    });
};

describe('a React app', () => {
  it('starts where it is mounted, and each event that does something is an action', () => {
    expect(entries.map((entry) => `${entry.trigger.kind} ${entry.name}`).sort()).toEqual([
      'ui App start',
      'ui BookingForm · confirm: clearDraft',
      'ui BookingForm · submit: createBooking',
      'ui Bookings · click: cancelBooking',
    ]);
  });

  it('renders through memo, forwardRef and lazy, named or default', () => {
    const path = steps('App start') ?? [];
    expect(path.filter((step) => step.startsWith('App renders'))).toEqual([
      'App renders memo()$0',
      'App renders React.forwardRef()$0',
      'App renders BookingForm',
      'App renders Bookings',
      'App renders About',
    ]);
  });

  it('runs a useCallback function where it is called, not where it is made', () => {
    const path = steps('App start') ?? [];
    expect(path).toContain('BookingForm.useEffect()$0 call BookingForm.useCallback()$0');
    expect(path.filter((step) => step.startsWith('BookingForm invokes'))).toEqual([
      'BookingForm invokes BookingForm.useEffect()$0',
      'BookingForm invokes BookingForm.fn$0',
      'BookingForm invokes BookingForm.fn$1',
    ]);
  });

  it('follows an event to what it does', () => {
    expect(steps('BookingForm · submit: createBooking')).toEqual([
      'BookingForm.useCallback()$0~2 call createBooking',
      'createBooking call post',
    ]);
  });
});
