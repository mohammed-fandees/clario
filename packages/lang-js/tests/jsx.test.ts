import { readdirSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { analyzeProject } from '../src/index.ts';

const root = fileURLToPath(new URL('../../../fixtures/js/link-jsx/', import.meta.url));
const files = readdirSync(join(root, 'src')).map((file) => `src/${file}`);
const { edges, calls } = analyzeProject({ root, files });
const short = (id: string) => id.slice(id.indexOf('#') + 1);
const from = (owner: string, ...kinds: string[]) =>
  edges
    .filter((edge) => short(edge.from) === owner && kinds.includes(edge.kind))
    .map((edge) => `${short(edge.to)} ${edge.confidence}`);

describe('components', () => {
  it('links a component to those it renders, wherever they sit in its markup', () => {
    expect(from('Page', 'renders')).toEqual([
      'Dialog certain',
      'Field certain',
      'Passive certain',
      'Legacy.render certain',
    ]);
    expect(from('Page.items.map()$0', 'renders')).toEqual(['Row certain']);
    expect(from('Legacy.render', 'renders')).toEqual(['Helper certain']);
  });

  it('keeps the props a component gets, by name', () => {
    const dialog = edges.find((edge) => edge.kind === 'renders' && short(edge.to) === 'Dialog');
    expect(dialog?.args).toEqual([
      { expr: '"Edit"', param: 'title' },
      { expr: 'save', param: 'onSave' },
      { expr: 'close', param: 'onClose' },
    ]);
    expect(dialog?.at).toEqual([13, 6]);
  });

  it('says which prop a function is given as, since that is what runs it', () => {
    const given = edges.filter(
      (edge) => edge.kind === 'invokes' && short(edge.to).endsWith('save'),
    );
    expect(new Set(given.map((edge) => edge.via))).toEqual(new Set(['onSave', 'onNever']));
  });

  it('draws no edge to an element or to a component of a package', () => {
    const targets = edges.filter((edge) => edge.kind === 'renders').map((edge) => edge.to);
    expect(targets.filter((id) => id.startsWith('pkg:'))).toEqual([]);
  });
});

describe('functions given as props', () => {
  it('are run by the component that hands them over, not by the shared one that calls them', () => {
    expect(from('Page', 'invokes').sort()).toEqual([
      'Page.close likely',
      'Page.fn$0 likely',
      'Page.items.map()$0 likely',
      'rename likely',
      'save guess',
      'save likely',
      'track likely',
    ]);
    expect(from('Dialog', 'invokes')).toEqual(['Dialog.fn$0 likely']);
    expect(from('Dialog.fn$0', 'call', 'invokes')).toEqual([]);
  });

  it('are a guess inside an object', () => {
    expect(from('Other', 'invokes')).toEqual(['rename likely', 'track guess']);
  });

  it('leave no unknown call behind in the component, unless nobody passes them', () => {
    const lost = edges.filter((edge) => edge.kind === 'dynamic');
    expect(lost.map((edge) => `${short(edge.from)} ${edge.via}`)).toEqual(['Orphan onGone']);
  });
});

describe('markup as facts', () => {
  const childrenOf = (callee: string) => {
    const props = calls.find((site) => site.callee === callee)?.args[0];
    const children = props?.kind === 'object' ? props.props.children : undefined;
    return children?.kind === 'list'
      ? children.items.map((item) => (item.kind === 'call' ? item.site.callee : item.kind))
      : undefined;
  };

  it('holds what stands inside it, and nothing for a tag that closes itself', () => {
    expect(childrenOf('<main>')).toEqual([
      '<Dialog>',
      'items.map',
      '<Passive>',
      '<Icon>',
      '<Legacy>',
    ]);
    expect(childrenOf('<Dialog>')).toEqual(['<Field>']);
    expect(childrenOf('<Passive>')).toBeUndefined();
  });

  it('is a call with one object of props, for plugins', () => {
    const icon = calls.find((site) => site.callee === '<Icon>');
    expect(icon).toMatchObject({
      element: true,
      target: 'pkg:icons#Icon',
      args: [{ kind: 'object', props: { onClick: { kind: 'function' } } }],
    });
    const element = calls.find((site) => site.callee === '<main>');
    expect(element?.target).toBeUndefined();
    expect(element?.handed).toMatchObject([{ argument: 0, prop: 'onClick' }]);
  });
});
