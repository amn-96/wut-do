import { describe, expect, it } from 'vitest';
import { detectToc, splitBlocks } from '../src';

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
});

describe('detectToc', () => {
  const guide = ['TABLE OF CONTENTS', '', '1. Introduction', '2. Walkthrough', '', '', '1. Introduction', '----------------', '', 'Hello.', '', '=== Boss: Dragon ===', '', 'WALKTHROUGH', '===========', '', 'Go left.', '', '2.1 Forest Area', '', 'Trees.'].join('\n');
  it('finds banners, caps, numbered', () => {
    const titles = detectToc(guide).map((e) => e.title);
    expect(titles).toContain('Boss: Dragon');
    expect(titles).toContain('WALKTHROUGH');
    expect(titles).toContain('2.1 Forest Area');
  });
  it('marks dotted numbering as level 2', () => {
    expect(detectToc(guide).find((e) => e.title.startsWith('2.1'))?.level).toBe(2);
  });
  it('keeps only the later occurrence of a duplicated title', () => {
    const hits = detectToc(guide).filter((e) => e.title.toLowerCase().includes('introduction'));
    expect(hits).toHaveLength(1);
    expect(hits[0]!.line).toBeGreaterThan(5);
  });
});
