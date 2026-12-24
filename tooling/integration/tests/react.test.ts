import { readdirSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { assembleGraph, derive } from '@clario/core';
import { runPlugins } from '@clario/detectors';
import { jsAdapter } from '@clario/lang-js';
import { describe, expect, it } from 'vitest';

const analyze = (fixture: string) => {
  const root = fileURLToPath(new URL(`../../../fixtures/js/${fixture}/`, import.meta.url));
  const files = (readdirSync(join(root, 'src'), { recursive: true }) as string[])
    .filter((file) => /\.jsx?$/.test(file))
    .map((file) => `src/${file.split('\\').join('/')}`);
  const result = jsAdapter.analyze({ root, files });
  const { graph, entries } = runPlugins({ graph: assembleGraph(result), calls: result.calls });
  const { actions, edges, features } = derive({ graph, entries });
  const byId = new Map(edges.map((edge) => [edge.id, edge]));
  const steps = (name: string) =>
    actions
      .find((action) => action.name === name)
      ?.steps.flatMap(({ edge }) => {
        const found = byId.get(edge);
        return found ? [`${short(found.from)} ${found.kind} ${short(found.to)}`] : [];
      });
  return { entries, features, steps };
};
const short = (id: string) => id.slice(id.indexOf('#') + 1);

describe('a React app', () => {
  const { entries, steps } = analyze('detect-react');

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

describe('an app with React Router', () => {
  const { entries, features, steps } = analyze('detect-react-router');

  it('has a page per route, behind its layouts and guards, in lists and in markup', () => {
    const pages = entries
      .filter((entry) => entry.trigger.detector === 'react-router')
      .map(({ name, node, before = [] }) => [name, ...[...before, node].map(short)].join(' > '));
    expect(pages.sort()).toEqual([
      '/ > Shell > Home',
      '/* > Shell > NotFound',
      '/patients > Shell > Guard > Patients',
      '/patients/:patientId > Shell > Guard > Patient',
      '/reports > Shell > Guard > Allow > Reports',
      '/settings > Shell > Settings',
      '/settings/profile/* > Shell > Guard > Settings',
      'Guard · layout > Guard',
      'Shell · layout > Shell',
    ]);
  });

  it('walks a page through what stands in front of it, and groups pages by their path', () => {
    expect(steps('/patients')).toEqual(['Shell next Guard', 'Guard next Patients']);
    expect(features.map((feature) => feature.id)).toEqual(
      expect.arrayContaining(['feat:patients', 'feat:reports', 'feat:settings']),
    );
  });

  it('keeps the pages out of the path that starts the app', () => {
    expect(steps('App start')).toEqual([
      '<module> call createRoot',
      '<module> renders App',
      'App call isOn',
    ]);
  });
});
