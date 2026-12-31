import { existsSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { declaredToc, findMatches, lastAtOrBefore, splitBlocks } from '../src';

const prose = `This is a long paragraph that was hard wrapped at about seventy-nine columns
by the original guide author so that it would fit in a terminal window back in
the nineties and now needs to be joined back together for a phone screen.`;

const art = `   +-----+-----+
   | HP  | MP  |
   +-----+-----+`;

describe('splitBlocks', () => {
  it('joins wrapped prose', () => {
    const [b] = splitBlocks(prose);
    expect(b?.type).toBe('prose');
    expect(b?.text).not.toContain('\n');
  });
  it('keeps ascii art verbatim', () => {
    const [b] = splitBlocks(art);
    expect(b?.type).toBe('pre');
    expect(b?.text).toBe(art);
  });
  it('keeps column-aligned tables verbatim', () => {
    const t = 'Item        Price     Where\nPotion      50        Town\nEther       300       Castle';
    expect(splitBlocks(t)[0]?.type).toBe('pre');
  });
  it('records the source line of each block', () => {
    expect(splitBlocks(`a\n\n\n${art}\n\nb`).map((b) => b.line)).toEqual([0, 3, 7]);
  });
});

describe('declaredToc', () => {
  const guide = [
    'My Guide v1.0', '', 'TABLE OF CONTENTS', '', 'I.   Introduction ........ [INTR]', 'II.  Walkthrough ......... [WLKT]',
    '     Day 1 ............... [WK01]', 'III. Bosses', '', '', '',
    '=== I. Introduction [INTR] ===', 'Hello. The Bosses section is below.', '', '=== II. Walkthrough [WLKT] ===', '', 'WK01 - Day 1', 'Go left.',
    '', 'Bosses are hard.', '', 'III. BOSSES', '------', 'Dragon.',
  ];
  const toc = declaredToc(guide.join('\n'));
  it('reads the author list with codes and levels', () => {
    expect(toc.map((e) => [e.title, e.code, e.level])).toEqual([
      ['Introduction', 'INTR', 1], ['Walkthrough', 'WLKT', 1], ['Day 1', 'WK01', 2], ['Bosses', undefined, 1],
    ]);
  });
  it('locates sections by search code, then by heading-shaped title in listed order', () => {
    expect(toc.map((e) => e.line)).toEqual([11, 14, 16, 21]);
  });
  it('ignores prose mentions and leaves unfound entries unlinked', () => {
    const t = declaredToc(['Contents', '1. Intro', '2. Secrets', '', '', '', '1. Intro', 'The secrets are in the shed.'].join('\n'));
    expect(t.map((e) => e.line)).toEqual([6, null]);
  });
  it('returns nothing when the guide declares no contents (no guessing)', () => {
    expect(declaredToc('WALKTHROUGH\n===========\n\nGo left.\n\n1. Introduction\n')).toEqual([]);
    expect(declaredToc('I updated the table of contents. Anyway, more soon.\n1. A\n2. B\n')).toEqual([]);
  });
});

describe('findMatches', () => {
  it('finds every case-insensitive literal occurrence', () => {
    expect(findMatches(['Day 1 [WK01]', 'wk01 again wk01', 'x'], 'WK01')).toEqual([
      { item: 0, start: 7, end: 11 }, { item: 1, start: 0, end: 4 }, { item: 1, start: 11, end: 15 },
    ]);
    expect(findMatches(['a'], '  ')).toEqual([]);
  });
});

// Regression floor over real guides (14 TXT guides, 9 authors; gitignored, built by scripts/capture-fixtures.sh and scripts/build-corpus.ts). Spot checks pin exact lines.
const CORPUS = new URL('./fixtures/corpus/', import.meta.url);
const HAVE = existsSync(new URL('gf-ct-55027.txt', CORPUS));
describe.skipIf(!HAVE)('declaredToc on the real-guide corpus', () => {
  const run = (f: string) => {
    const text = readFileSync(new URL(f, CORPUS), 'utf8');
    return { lines: text.split('\n'), toc: declaredToc(text) };
  };
  const expected: Record<string, [entries: number, located: number]> = {
    'gf-ct-55027.txt': [25, 25], 'gf-ct-17035.txt': [48, 46], 'neo-ct-26242.txt': [38, 36], 'neo-ct-enemyai.txt': [11, 11], 'neo-dos-julius.txt': [11, 11],
    'pe-1599619-text.txt': [29, 29], 'pe-186724.txt': [22, 22], 'pe-267901-chrysler-a.txt': [6, 5], 'pe-39901-f.txt': [23, 19],
    'pe-41089-g.txt': [37, 33], 'pe-41679-story.txt': [15, 14], 'pe-78288-l38.txt': [8, 7],
    'pe-28658-walkthrough.txt': [0, 0], 'pe-31680-e.txt': [0, 0], 'pe-54125-debug.txt': [0, 0],
  };
  for (const [f, [n, located]] of Object.entries(expected)) {
    it(`${f}: ${located}/${n} located`, () => {
      const { toc } = run(f);
      expect(toc.length).toBe(n);
      expect(toc.filter((e) => e.line !== null).length).toBeGreaterThanOrEqual(located);
    });
  }
  it('lands on the real headings', () => {
    const at = (f: string, title: string) => { const { lines, toc } = run(f); const e = toc.find((x) => x.title === title)!; return lines[e.line!]!.trim(); };
    expect(at('gf-ct-55027.txt', 'Enemies')).toBe('-=  7. Enemies  -=');
    expect(at('pe-41089-g.txt', 'WALKTHROUGH')).toBe('7/  W A L K T H R O U G H');
    expect(at('pe-186724.txt', 'Day 6: Liberation')).toMatch(/^06\) Day 6/);
    expect(at('pe-267901-chrysler-a.txt', 'PREPS (SOME THINGS YOU SHOULD KNOW)')).toBe('3-///PREPARATIONS///');
    expect(at('neo-dos-julius.txt', 'Boss Guide')).toBe('~ Boss Guide [#6]');
    expect(at('gf-ct-17035.txt', "Magus' Castle")).toBe("2-O:  MAGUS' CASTLE"); // not the earlier "== ON TO MAGUS' CASTLE! ==" banner
  });
});

describe('lastAtOrBefore', () => {
  const starts = [0, 3, 7, 7, 20];
  it('finds the block or section a source line falls in', () => {
    expect([0, 2, 3, 6, 19, 20, 500].map((line) => lastAtOrBefore(starts, line))).toEqual([0, 0, 1, 1, 3, 4, 4]);
  });
  it('is -1 before the first entry or in an empty list', () => {
    expect(lastAtOrBefore([5, 9], 4)).toBe(-1);
    expect(lastAtOrBefore([], 4)).toBe(-1);
  });
});
