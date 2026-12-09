import type { CgraphDocument } from '@clario/schema';
import { describe, expect, it } from 'vitest';
import { renderImpactComment } from '../src/impact-markdown.ts';

interface Spec {
  feature: string;
  actions: string[];
}

/** Only the parts of a document the comment reads. */
const documentOf = (specs: Spec[]) => {
  const features = specs.map((spec, i) => ({ id: `feat:${i}`, name: spec.feature }));
  const actions = specs.flatMap((spec, i) =>
    spec.actions.map((name) => ({ id: `act:${name}`, name, feature: `feat:${i}` })),
  );
  return { document: { features, actions } as unknown as CgraphDocument, actions };
};

const render = (specs: Spec[], deleted: string[] = []) => {
  const { document, actions } = documentOf(specs);
  return renderImpactComment({
    document,
    files: 3,
    changed: 3,
    actions: actions.map((action) => action.id),
    deleted,
  });
};

describe('renderImpactComment', () => {
  it('keeps a scoped package name from mentioning its owner', () => {
    const text = render([{ feature: '@clario/core', actions: ['GET /a'] }]);
    expect(text).toContain('**`@clario/core`**\n- `GET /a`');
    expect(text).not.toMatch(/\*\*@/);
  });

  it('keeps Markdown in a feature name from taking effect', () => {
    const text = render([{ feature: 'a*b_<c>', actions: ['GET /a'] }]);
    expect(text).toContain('**`a*b_<c>`**');
  });

  it('keeps a backtick or a line break in a name inside its code span', () => {
    const text = render(
      [{ feature: 'we`ird\nname', actions: ['x`y'] }],
      ['src/a`b.js', 'src/new\nline.js'],
    );
    expect(text).toContain("**`we'ird name`**\n- `x'y`");
    expect(text).toContain("`src/a'b.js`, `src/new line.js`");
  });

  it('lists up to 50 actions, then counts the rest and the features they sit in', () => {
    const specs: Spec[] = [
      { feature: 'One', actions: Array.from({ length: 40 }, (_, i) => `GET /one/${i}`) },
      { feature: 'Two', actions: Array.from({ length: 15 }, (_, i) => `GET /two/${i}`) },
      { feature: 'Three', actions: ['GET /three/0', 'GET /three/1'] },
    ];
    const text = render(specs);
    expect(text.match(/^- `/gm)).toHaveLength(50);
    expect(text).toContain('`GET /one/39`');
    expect(text).toContain('`GET /two/9`');
    expect(text).not.toContain('`GET /two/10`');
    expect(text).toContain('and 7 more actions in 2 features.');
  });

  it('says action and feature, singular, for one left over', () => {
    const text = render([
      { feature: 'One', actions: Array.from({ length: 51 }, (_, i) => `a${i}`) },
    ]);
    expect(text).toContain('and 1 more action in 1 feature.');
  });

  it('does not mention more actions when all fit', () => {
    const text = render([
      { feature: 'One', actions: Array.from({ length: 50 }, (_, i) => `a${i}`) },
    ]);
    expect(text).not.toContain('more action');
  });

  it('stays well under the 65,536 character limit however big the change is', () => {
    const long = 'x'.repeat(5000);
    const specs: Spec[] = Array.from({ length: 200 }, (_, i) => ({
      feature: `${long}${i}`,
      actions: Array.from({ length: 20 }, (_, j) => `${long}-${i}-${j}`),
    }));
    const deleted = Array.from({ length: 500 }, (_, i) => `src/${long}${i}.js`);
    const text = render(specs, deleted);
    expect(text.length).toBeLessThan(40_000);
    expect(text.startsWith('<!-- clario-impact -->\n')).toBe(true);
    expect(text).toContain('more actions in');
    expect(text).toContain('more deleted files');
  });

  it('lists the first 20 deleted files and counts the rest', () => {
    const deleted = Array.from({ length: 23 }, (_, i) => `src/f${i}.js`);
    const text = render([{ feature: 'One', actions: ['a'] }], deleted);
    expect(text).toContain("Couldn't map 23 deleted files: `src/f0.js`");
    expect(text).toContain('`src/f19.js` and 3 more deleted files.');
    expect(text).not.toContain('src/f20.js');
  });
});
