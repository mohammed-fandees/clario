import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { analyzeProject } from '../src/index.ts';

/** Who runs what in `src/a.tsx`, as `go > save likely`; functions handed over are left out. */
const linksOf = (code: string, more: Record<string, string> = {}) => {
  const root = mkdtempSync(join(tmpdir(), 'clario-js-'));
  const files: Record<string, string> = { 'src/a.tsx': code, ...more };
  for (const [name, text] of Object.entries(files)) {
    mkdirSync(dirname(join(root, name)), { recursive: true });
    writeFileSync(join(root, name), text);
  }
  const short = (id: string) => id.slice(id.indexOf('#') + 1);
  return analyzeProject({ root, files: Object.keys(files) })
    .edges.filter((edge) => edge.kind !== 'passes' && !edge.to.startsWith('pkg:'))
    .map((edge) => `${short(edge.from)} > ${short(edge.to)} ${edge.confidence}`);
};

describe('a function picked by a condition', () => {
  const TWO = 'function f() {}\nfunction g() {}\n';

  it.each([
    ['in place', '(on ? f : g)();'],
    ['kept in a variable', 'const run = on ? f : g;\n  run();'],
    ['or a default', '(on && f || g)();'],
  ])('%s, leads to both', (_name, body) => {
    expect(linksOf(`${TWO}export function go(on: boolean) {\n  ${body}\n}`)).toEqual([
      'go > f guess',
      'go > g guess',
    ]);
  });

  it('is likely when only one side is a function of the project', () => {
    expect(linksOf(`${TWO}export const go = (on: boolean) => (on ? f : undefined)?.();`)).toEqual([
      'go > f likely',
    ]);
  });

  it('draws both components', () => {
    const code = `const A = () => <b />;\nconst B = () => <i />;
export function Page({ on }) {\n  const Shown = on ? A : B;\n  return <Shown />;\n}`;
    expect(linksOf(code)).toEqual(['Page > A guess', 'Page > B guess']);
  });
});

describe('a function a function gives back', () => {
  it('and called at once', () => {
    const code =
      'function save() {}\nconst make = (a: number) => (b: number) => save();\nexport function go() {\n  make(1)(2);\n}';
    expect(linksOf(code)).toEqual(
      expect.arrayContaining([
        'go > make certain',
        'go > make.fn$0 likely',
        'make.fn$0 > save certain',
      ]),
    );
  });

  it('by a package, is not the function the package was given', () => {
    const code =
      "import { connect } from 'redux';\nfunction Page() {}\nexport const go = () => connect((state) => state)(Page);";
    // Handing it over is the one link there is.
    expect(linksOf(code).filter((link) => link.startsWith('go > go.connect()$0'))).toHaveLength(1);
  });
});

describe('a function a package keeps', () => {
  const given = (body: string) =>
    linksOf(`import { createStore, debounce } from 'pkg';\nfunction send() {}\n${body}`);

  it('runs when what came back is called', () => {
    expect(given('const later = debounce(send, 10);\nexport const go = () => later();')).toContain(
      'go > send likely',
    );
  });

  it.each([
    [
      'for what ends it',
      'const unsubscribe = debounce(send);\nexport const go = () => unsubscribe();',
    ],
    ['for what it made once', 'const store = createStore(send);\nexport const go = () => store();'],
  ])('is not run by the name %s', (_name, body) => {
    expect(given(body).filter((link) => link.startsWith('go > send'))).toEqual([]);
  });
});

describe('a component a package wraps', () => {
  it('is drawn through the name it gets', () => {
    const code =
      "import { observer } from 'mobx-react';\nconst View = () => <b />;\nconst Shown = observer(View);\nexport const Page = () => <Shown />;";
    expect(linksOf(code)).toContain('Page > View certain');
  });
});

describe('a component under another name', () => {
  it.each([
    ['given to it', 'export const Shown = View;'],
    [
      'by a wrapper of the project',
      'const wrap = (Inner) => {\n  const Made = () => <Inner />;\n  return Made;\n};\nexport const Shown = wrap(View);',
    ],
  ])('%s, also from another file', (_name, made) => {
    const links = linksOf("import { Shown } from './kit';\nexport const Page = () => <Shown />;", {
      'src/kit.tsx': `export const View = () => <b />;\n${made}`,
    });
    expect(links).toContain(
      made.includes('wrap') ? 'Page > wrap.Made likely' : 'Page > View likely',
    );
    expect(links.filter((link) => link.includes('Page > <dynamic>'))).toEqual([]);
  });
});

describe('getters and setters', () => {
  const USER =
    'export class User {\n  get name() { return read(); }\n  set name(to) { write(to); }\n  plain = 1;\n}\nfunction read() {}\nfunction write(to) {}\n';
  const go = (body: string) =>
    linksOf(`${USER}export function go(user: User) {\n  ${body}\n}`).filter((link) =>
      link.startsWith('go'),
    );

  it.each([
    ['read', 'return user.name;', ['go > User.get:name certain']],
    ['read in a list', 'return [user?.name];', ['go > User.get:name certain']],
    ['set', "user.name = 'x';", ['go > User.set:name certain']],
    [
      'read and set',
      "user.name += 'x';",
      ['go > User.get:name certain', 'go > User.set:name certain'],
    ],
    ['a plain property', 'return user.plain;', []],
  ])('%s', (_name, body, expected) => {
    expect(go(body)).toEqual(expected);
  });

  it('on this, and of an object', () => {
    const code =
      'class A {\n  get x() { return 1; }\n  sum() { return this.x; }\n}\nexport const o = { get y() { return 2; } };\nexport const go = () => o.y;';
    expect(linksOf(code)).toEqual(['A.sum > A.get:x certain', 'go > o.get:y certain']);
  });
});

describe('a method replaced in a subclass', () => {
  const KINDS =
    'class Base {\n  run() { this.step(); }\n  step() {}\n}\nclass Own extends Base {\n  step() { super.step(); }\n}\n';

  it('may run where the base calls it', () => {
    const links = linksOf(`${KINDS}export const go = (one: Base) => one.step();`);
    expect(links).toEqual(
      expect.arrayContaining([
        'Base.run > Base.step certain',
        'Base.run > Own.step guess',
        'go > Base.step certain',
        'go > Own.step guess',
      ]),
    );
    expect(links).toContain('Own.step > Base.step certain');
    expect(links).not.toContain('Own.step > Own.step guess');
  });

  it('does not where the object is made right there', () => {
    expect(linksOf(`${KINDS}export const go = () => new Base().step();`)).not.toContain(
      'go > Own.step guess',
    );
  });
});

describe('a component nobody can tell', () => {
  it.each([
    ['by a key', 'const Shown = ALL[kind];\n  return <Shown />;'],
    ['out of a list', 'return LIST.map(({ Shown }) => <Shown />);'],
  ])('picked %s is marked unknown', (_name, body) => {
    const code = `const A = () => <b />;\nconst ALL = { a: A };\nconst LIST = [{ Shown: A }];\nexport function Page({ kind }) {\n  ${body}\n}`;
    expect(linksOf(code).filter((link) => !link.includes('invokes'))).toContainEqual(
      expect.stringMatching(/^Page(?:\.LIST\.map\(\)\$0)? > <dynamic> unknown$/),
    );
  });

  it('is not when a package made it, or whoever draws the component gives it', () => {
    const code = `import { styled } from 'styles';
import { Icon } from 'icons';
const Box = styled('div');
const ICONS = { a: Icon };
const LINKS = [{ Mark: Icon }];
const Button = ({ icon: Shown }) => <Shown />;
export function Page({ kind }) {
  const Picked = ICONS[kind];
  return <Box><Button icon={Icon} /><Picked />{LINKS.map(({ Mark }) => <Mark />)}</Box>;
}`;
    expect(linksOf(code).filter((link) => link.includes('<dynamic>'))).toEqual([]);
  });
});
