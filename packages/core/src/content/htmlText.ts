/**
 * Guide HTML as plain text, for search and AI. A table row stays on one line with each value under its column header
 * ("Item: Potion; Location: Route 201"), cells that are only an icon read as its alt text, and an element marked `data-line`
 * reads as one line.
 */
export function htmlToText(html: string): string {
  return render(parse(html)).replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim();
}

interface Element { tag: string; attrs: string; children: Array<Element | string> }

const VOID = new Set(['br', 'img', 'hr', 'input', 'meta', 'link', 'source', 'wbr', 'col', 'area', 'embed', 'track']);
const BLOCK = new Set(['p', 'div', 'li', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'tr', 'ul', 'ol', 'section']);
const ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', nbsp: ' ' };

const decode = (text: string) => text.replace(/&(amp|lt|gt|quot|nbsp|#\d+|#x[\da-f]+);/gi, (entity, name: string) => {
  if (name[0] !== '#') return ENTITIES[name] ?? entity;
  const code = Number(name[1] === 'x' ? `0${name.slice(1)}` : name.slice(1));
  return code === 160 ? ' ' : String.fromCodePoint(code);
});

/** Enough of a parser for the serialized HTML providers return; core has no synchronous DOM. */
function parse(html: string): Element {
  const root: Element = { tag: '', attrs: '', children: [] };
  const open = [root];
  const source = html.replace(/<!--[\s\S]*?-->|<(script|style)\b[\s\S]*?<\/\1>/gi, '');
  for (const [token, closing, name, attrs, text] of source.matchAll(/<(\/?)([a-z][\w-]*)((?:"[^"]*"|'[^']*'|[^>"'])*)>|([^<]+|<)/gi)) {
    const parent = open.at(-1)!;
    if (text !== undefined) { parent.children.push(decode(token)); continue; }
    const tag = name!.toLowerCase();
    if (closing) {
      const at = open.findLastIndex((el) => el.tag === tag);
      if (at > 0) open.length = at;
      continue;
    }
    const el: Element = { tag, attrs: attrs!, children: [] };
    parent.children.push(el);
    if (!VOID.has(tag) && !attrs!.endsWith('/')) open.push(el);
  }
  return root;
}

const attr = (el: Element, name: string) => el.attrs.match(new RegExp(`\\s${name}="([^"]*)"`))?.[1];
const lines = (text: string) => text.split('\n').map((line) => line.replace(/\s+/g, ' ').trim()).filter(Boolean);
const elements = (el: Element) => el.children.filter((child): child is Element => typeof child !== 'string');

function render(node: Element | string): string {
  if (typeof node === 'string') return node;
  if (node.tag === 'br') return '\n';
  if (node.tag === 'table') return `\n\n${tableText(node)}\n\n`;
  const text = node.children.map(render).join('');
  if (/\sdata-line\b/.test(node.attrs)) return `${lines(text).reduce((joined, line) => `${joined}${joined.endsWith(':') ? ' ' : ', '}${line}`)}\n`;
  return BLOCK.has(node.tag) ? `${text}\n` : text;
}

const alts = (el: Element): string[] => (el.tag === 'img' ? [decode(attr(el, 'alt') ?? '')].filter(Boolean) : elements(el).flatMap(alts));
const rowsOf = (el: Element): Element[] => elements(el).flatMap((child) => (child.tag === 'tr' ? [child] : child.tag === 'table' ? [] : rowsOf(child)));

interface Cell { header: boolean; lines: string[]; icon: boolean }

/** The words all the labels start with: a value spanning "Rate Morning" to "Rate Night" is a "Rate". */
const commonWords = (labels: string[]) => {
  const words = labels.map((label) => label.split(' '));
  const end = words[0]!.findIndex((word, i) => words.some((other) => other[i] !== word));
  return words[0]!.slice(0, end < 0 ? undefined : end).join(' ');
};

function tableText(table: Element): string {
  /** Cells reaching down from earlier rows, by column. */
  const carried: Array<{ cell: Cell; rows: number } | undefined> = [];
  const rows = rowsOf(table).map((tr) => {
    const row: Array<{ cell: Cell; own: boolean }> = [];
    carried.forEach((span, column) => {
      if (!span) return;
      row[column] = { cell: span.cell, own: false };
      if (!--span.rows) carried[column] = undefined;
    });
    let column = 0;
    for (const td of elements(tr).filter((el) => el.tag === 'td' || el.tag === 'th')) {
      while (row[column]) column++;
      const text = lines(render({ ...td, tag: '' }));
      const cell: Cell = { header: td.tag === 'th', lines: text.length ? text : alts(td), icon: !text.length };
      for (let span = Number(attr(td, 'colspan') ?? 1); span > 0; span--, column++) {
        row[column] = { cell, own: true };
        const down = Number(attr(td, 'rowspan') ?? 1) - 1;
        if (down > 0) carried[column] = { cell, rows: down };
      }
    }
    return row;
  });

  const isHeader = (cells: Cell[]) => cells.length > 1 && cells.every((cell) => cell.header);
  const unique = (row: typeof rows[number]) => [...new Set(row.filter(Boolean).map((slot) => slot.cell))];
  /** A sprite's alt text is often not the item's name ("Journal" for the Memo Pad), so it speaks only where there are no words. */
  const spoken = (cells: Cell[]) => (cells.some((cell) => !cell.icon && cell.lines.length) ? cells.filter((cell) => !cell.icon) : cells);
  const headed = rows.some((row) => isHeader(unique(row)));
  const out: Array<{ text: string; icon?: boolean }> = [];
  let labels: string[] = [];
  let heading = false, unused = false, titled = false;
  for (const row of rows) {
    const cells = unique(row);
    const own = cells.filter((cell) => row.some((slot) => slot?.own && slot.cell === cell));
    if (cells.length < 2) {
      titled ||= !!cells[0]?.header;
      out.push(...(own[0]?.lines ?? []).map((text) => ({ text, icon: own[0]!.icon })));
      heading = false;
    } else if (isHeader(cells)) {
      const above = heading ? labels : [];
      labels = Array.from(row, (slot, column) => {
        const name = slot?.cell.lines.join(' ') ?? '';
        const top = above[column] ?? '';
        return !top || top === name ? name : `${top} ${name}`;
      });
      heading = unused = true;
    } else if (!headed) {
      const texts = spoken(own).filter((cell) => cell.lines.length);
      const inline = texts.every((cell) => cell.lines.length === 1);
      out.push(...(inline ? [{ text: texts.flatMap((cell) => cell.lines).join(' '), icon: texts.every((cell) => cell.icon) }] : texts.flatMap((cell) => cell.lines.map((text) => ({ text })))));
    } else {
      heading = unused = false;
      const groups = new Map<string, Cell[]>();
      for (const cell of cells) {
        const label = labels.length ? commonWords(labels.filter((_, column) => row[column]?.cell === cell)) : '';
        groups.set(label, [...(groups.get(label) ?? []), cell]);
      }
      out.push({ text: [...groups].flatMap(([label, group]) => {
        const value = spoken(group).map((cell) => cell.lines.join(', ')).filter(Boolean).join(' ');
        return value ? [label ? `${label}: ${value}` : value] : [];
      }).join('; ') });
    }
  }
  if (unused) out.push({ text: labels.join('; ') });

  const words = out.filter((line) => !line.icon).map((line) => line.text).join(' ');
  const text = out.filter((line) => line.text && !(line.icon && words.includes(line.text))).map((line) => line.text);
  // A small table of loose facts (one trainer, one Pokémon) is one value of the table around it.
  return !headed && !titled && text.join(', ').length <= 120 ? text.join(', ') : text.join('\n');
}
