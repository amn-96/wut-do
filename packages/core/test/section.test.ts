import { describe, expect, it } from 'vitest';
import { READING_MARKER, htmlToText, scopeOf, isWalkthrough, linkableItems, parseSummary, sectionAt, summaryMessages, toViewDoc } from '../src';

const textDoc = (lines: string[], toc: Array<{ title: string; line: number | null }>) => ({ ...toViewDoc({ kind: 'txt', text: lines.join('\n') }), toc: toc.map((e) => ({ ...e, level: 1 as const })) });
const lines = Array.from({ length: 30 }, (_, i) => `line ${i}`);

describe('sectionAt', () => {
  it('takes the whole contents entry the reader is in, with the marker at their line', () => {
    const doc = textDoc(lines, [{ title: 'Intro', line: 0 }, { title: 'Dungeon 1', line: 10 }, { title: 'Dungeon 2', line: 20 }]);
    const s = sectionAt(doc, { line: 14 }, 10_000)!;
    expect(s.title).toBe('Dungeon 1');
    expect(s.trimmed).toBe(false);
    expect(s.text.split('\n')).toEqual([...lines.slice(10, 14), READING_MARKER, ...lines.slice(14, 20)]);
  });
  it('skips contents entries that could not be located', () => {
    const doc = textDoc(lines, [{ title: 'Intro', line: 0 }, { title: 'Lost', line: null }, { title: 'Next', line: 20 }]);
    expect(sectionAt(doc, { line: 5 }, 10_000)!.title).toBe('Intro');
  });
  it('trims a long section to the stretch around the reader', () => {
    const long = Array.from({ length: 2000 }, (_, i) => `row ${i}`);
    const s = sectionAt(textDoc(long, [{ title: 'Big', line: 0 }]), { line: 1000 }, 500)!;
    expect(s.trimmed).toBe(true);
    expect(s.text.length).toBe(500);
    expect(s.text).toContain(READING_MARKER);
  });
  it('without contents, uses a window of lines around the reader', () => {
    const long = Array.from({ length: 2000 }, (_, i) => `row ${i}`);
    const s = sectionAt(textDoc(long, []), { line: 1000 }, 100_000)!;
    expect(s.title).toBe('');
    expect(s.text).toContain('row 700');
    expect(s.text).not.toContain('row 500\n');
  });
  it('uses the page the reader is on for multi-page guides', () => {
    const doc = toViewDoc({ kind: 'pages', pages: [{ title: 'Ch 1', url: 'a', html: '<p>one</p>' }, { title: 'Ch 2', url: 'b', html: '<p>Go left &amp; jump</p><p>Then right</p>' }] });
    const s = sectionAt(doc, { page: 1, frac: 0 }, 10_000)!;
    expect(s.title).toBe('Ch 2');
    expect(s.text).toContain('Go left & jump');
    expect(s.text).not.toContain('one');
  });
  it('has nothing for image guides', () => {
    expect(sectionAt(toViewDoc({ kind: 'image', images: [] }), {}, 1000)).toBeNull();
  });
});

describe('htmlToText', () => {
  it('drops scripts and tags, keeps paragraph breaks', () => {
    expect(htmlToText('<style>a{}</style><h2>Boss</h2><p>Hit it&nbsp;twice</p><script>x()</script><ul><li>a</li><li>b</li></ul>')).toBe('Boss\nHit it twice\na\nb');
  });
});

describe('summaryMessages', () => {
  it('puts the instruction in system and names the game and section', () => {
    const [sys, user] = summaryMessages('Be brief.', 'Zelda', { title: 'Forest', text: 'abc', trimmed: true });
    expect(sys).toEqual({ role: 'system', content: 'Be brief.' });
    expect(user!.content).toContain('Zelda, section "Forest"');
    expect(user!.content).toContain('too long');
    expect(user!.content.endsWith('abc')).toBe(true);
  });
});

describe('parseSummary', () => {
  it('reads the enforced shape and refuses anything else', () => {
    const ok = { key_items: [{ item: 'Bow', location: 'Big chest' }], summary: 'Beat it.', steps: ['Go left'] };
    expect(parseSummary(JSON.stringify(ok))).toEqual(ok);
    expect(parseSummary('1. Go left')).toBeUndefined();
    expect(parseSummary('{"steps":[]}')).toBeUndefined();
  });
});

describe('isWalkthrough', () => {
  it('needs steps, and honours the model saying no', () => {
    const reply = { key_items: [], summary: 'Beat it.', steps: ['Go left'] };
    expect(isWalkthrough(reply)).toBe(true);
    expect(isWalkthrough({ ...reply, walkthrough: false })).toBe(false);
    expect(isWalkthrough({ ...reply, walkthrough: true, steps: [] })).toBe(false);
  });
});

describe('linkableItems', () => {
  it('keeps the key items that occur in the section, ignoring case', () => {
    const summary = { key_items: [{ item: 'Big Key', location: '' }, { item: 'Hookshot', location: '' }, { item: 'Pendant of Courage', location: '' }], summary: '', steps: [] };
    expect(linkableItems(summary, 'Grab the big key, then the Pendant of Courage.')).toEqual(['Big Key', 'Pendant of Courage']);
  });
});

describe('scopeOf', () => {
  it('bounds a text guide to its contents entry and a paged guide to its page', () => {
    const doc = textDoc(lines, [{ title: 'Intro', line: 0 }, { title: 'Dungeon 1', line: 10 }, { title: 'Dungeon 2', line: 20 }]);
    expect(scopeOf(doc, { line: 14 })).toEqual({ lines: [10, 20], line: 14 });
    expect(scopeOf(doc, { line: 25 })).toEqual({ lines: [20, 30], line: 25 });
    const pages = toViewDoc({ kind: 'pages', pages: [{ title: 'a', url: 'a', html: '' }, { title: 'b', url: 'b', html: '' }] });
    expect(scopeOf(pages, { page: 1, frac: 0.4 })).toEqual({ page: 1, frac: 0.4 });
  });
});
