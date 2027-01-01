import { describe, expect, it } from 'vitest';
import { topLevelSetup } from '../src/setup.ts';

const texts = (code: string) => topLevelSetup('a.ts', code).map(({ text }) => text);

describe('topLevelSetup', () => {
  it('gives the calls made at the top of a file, without the code of the functions in them', () => {
    expect(texts("app.use( auth );\napp.get('/x', (q) => { go(q); });\nawait main();\n")).toEqual([
      'app.use(auth)',
      "app.get('/x',ƒ)",
      'await main()',
    ]);
  });

  it('is the same however the call is laid out or commented', () => {
    expect(texts('app.use(\n  // who\n  auth,\n);')).toEqual(texts('app.use(auth)'));
  });

  it('marks a chain kept in a variable or exported, and leaves other values out', () => {
    const code =
      "const a = new Hono().get('/a', (c) => 1);\nexport default new Hono().get('/b', h);\nconst n = 1;\nconst r = Router();\nfunction f() { g(); }\n";
    expect(topLevelSetup('a.ts', code)).toEqual([
      { text: "new Hono().get('/a',ƒ)", lines: [1, 1], isValue: true },
      { text: "new Hono().get('/b',h)", lines: [2, 2], isValue: true },
    ]);
  });

  it('keeps the calls inside a block', () => {
    expect(texts('if (dev) { app.use(log); }')).toEqual(['if(dev){app.use(log);}']);
  });
});
