import { describe, expect, it } from 'vitest';
import { highlightLines } from '../../src/inspector/highlight.ts';

describe('highlightLines', () => {
  it('splits code into lines of coloured tokens that read back as the same text', async () => {
    const text = "const a = 1;\n\nreturn 'x';";
    const lines = await highlightLines(text, 'javascript');
    expect(lines.map((line) => line.map((token) => token.text).join(''))).toEqual(text.split('\n'));
    expect(lines[0]?.some((token) => token.color)).toBe(true);
  });

  it('colours with the page palette, not fixed colours, so light and dark both work', async () => {
    const lines = await highlightLines('const a = 1;', 'javascript');
    const colours = lines.flat().flatMap((token) => (token.color ? [token.color] : []));
    expect(colours.length).toBeGreaterThan(0);
    for (const colour of colours) expect(colour).toMatch(/^var\(--code-/);
  });

  it('gives plain, uncoloured text when the language is unknown', async () => {
    const lines = await highlightLines('x = 1\ny = 2', undefined);
    expect(lines).toEqual([[{ text: 'x = 1' }], [{ text: 'y = 2' }]]);
  });

  it('handles TypeScript', async () => {
    const lines = await highlightLines('const a: number = 1;', 'typescript');
    expect(lines[0]?.map((token) => token.text).join('')).toBe('const a: number = 1;');
    expect(lines[0]?.some((token) => token.color)).toBe(true);
  });

  it('keeps blank lines', async () => {
    const lines = await highlightLines('a\n\nb', 'javascript');
    expect(lines.length).toBe(3);
    expect(lines[1]?.map((token) => token.text).join('')).toBe('');
  });
});
