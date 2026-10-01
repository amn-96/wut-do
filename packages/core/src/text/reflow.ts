export interface Block { type: 'prose' | 'pre'; text: string }

/**
 * Classic TXT guides are hard-wrapped at ~79 cols. On a phone that makes ragged lines, so we join
 * wrapped prose into paragraphs and let CSS wrap it. ASCII art, tables, and lists are kept verbatim.
 */
export function splitBlocks(text: string): Block[] {
  const lines = text.replace(/\r\n?/g, '\n').split('\n');
  const groups: string[][] = [];
  let cur: string[] = [];
  for (const l of lines) {
    if (l.trim() === '') { if (cur.length) groups.push(cur); cur = []; } else cur.push(l);
  }
  if (cur.length) groups.push(cur);

  const blocks: Block[] = [];
  for (const g of groups) {
    blocks.push(isProse(g)
      ? { type: 'prose', text: g.map((l) => l.trim()).join(' ').replace(/\s{2,}/g, ' ') }
      : { type: 'pre', text: g.join('\n') });
  }
  return blocks;
}

function isProse(g: string[]): boolean {
  if (g.length < 2) return false;
  const lens = g.map((l) => l.trimEnd().length);
  const body = lens.slice(0, -1); // last line of a paragraph is naturally short
  if (Math.max(...lens) > 90 || body.some((n) => n < 35)) return false;
  for (const l of g) {
    if (/\S {3,}\S/.test(l)) return false; // column alignment
    if (/[|+\\/_=\-#*~<>^]{4,}/.test(l)) return false; // art / dividers
    if (/^\s*([-*o>]|\d+[.)]|\[.\])\s/.test(l)) return false; // list item
  }
  const symbols = g.join('').replace(/[A-Za-z0-9\s.,;:'"!?()-]/g, '').length;
  return symbols / g.join('').length < 0.04;
}
