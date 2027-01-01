/**
 * The walkthroughs' trainer, item, wild Pokémon, shop, reference (status ailments, shards, …) and boss cards, rebuilt as markup `BULBA_CSS` can lay out. Each stays a table
 * with its column headers (hidden by CSS) or `data-line` blocks, so `htmlToText` still reads rows with their meaning. A table
 * with any row of another shape is left as the wiki has it.
 */
export function restyle(body: Element, game: string): void {
  const own = ownMarks(body, game);
  body.querySelectorAll('table').forEach((table) => {
    const [head] = rowsOf(table);
    const [first, second] = head ? cellsOf(head).map(text) : [];
    const build = first === 'Trainer' && second === 'Pokémon' ? trainerTable
      : first === 'Item' && second === 'Location' ? itemTable
      : first === 'Pokémon' && cellsOf(head!).some((cell) => text(cell) === 'Rate') ? wildTable
      : (plain: Element) => martTable(plain) ?? factTable(plain);
    const rebuilt = build(table, own);
    if (rebuilt) table.replaceWith(rebuilt);
  });
  // Inner boxes first: a box of floors holds a box each.
  Array.from(body.querySelectorAll('table')).reverse().forEach(unwrap);
  // A gym's box is a card around these cards: only its heading stays.
  body.querySelectorAll('div.roundy').forEach((box) => {
    if (!box.querySelector('.partybox, .bp-list')) return;
    box.setAttribute('class', 'bp-gym');
    box.removeAttribute('style');
  });
  body.querySelectorAll('.partybox').forEach(partyCard);
  // Totem and story encounters are cards with no trainer around them.
  body.querySelectorAll('.PKMNbox').forEach((mon) => { if (!mon.closest('.partybox')) mon.replaceWith(make(mon, 'div', { class: 'bp-list bp-boss' }, partyMon(mon))); });
}

const text = (node: Node) => node.textContent!.replace(/\s+/g, ' ').trim();

/** The version marks ("R", "B") that link to the guide's own game. */
const ownMarks = (body: Element, game: string) => new Set(Array.from(body.querySelectorAll('th > a[title], td > a[title]'))
  .filter((link) => link.getAttribute('title')!.replace(/ Versions?$/, '') === game && text(link).length <= 3)
  .map(text));

/** A version column says nothing when every row has the same marks and they take in all of the guide's own. */
function saysNothing(rows: string[], own: Set<string>): boolean {
  const [marks, ...others] = new Set(rows);
  const has = marks?.split(' ') ?? [];
  return !others.length && own.size > 0 && [...own].every((mark) => has.includes(mark));
}
const cellsOf = (row: Element) => Array.from(row.children);
const rowsOf = (table: Element): Element[] =>
  Array.from(table.children).flatMap((child) => (child.tagName === 'TBODY' ? Array.from(child.children) : [child])).filter((child) => child.tagName === 'TR');
const span = (cell: Element) => Number(cell.getAttribute('colspan') ?? 1);

function make(like: Node, tag: string, attrs: Record<string, string | undefined> = {}, ...children: Array<Node | string | undefined>): Element {
  const el = like.ownerDocument!.createElement(tag);
  for (const [name, value] of Object.entries(attrs)) if (value !== undefined) el.setAttribute(name, value);
  el.append(...children.filter((child) => child !== undefined));
  return el;
}
/** Text `htmlToText` reads and the eye doesn't need. */
const spoken = (like: Node, words: string) => make(like, 'span', { class: 'bp-sr' }, words);
/** An element's content, to move elsewhere. Source line breaks go: `htmlToText` would read them as new lines. */
const kids = (el: Element | null | undefined) => Array.from(el?.childNodes ?? [], (node) => {
  if (node.nodeType === 3) node.textContent = node.textContent!.replace(/\s+/g, ' ');
  return node;
});

/** A sprite with the link around it, so tapping it still opens the Pokémon. */
const linked = (sprite: Element | null | undefined) => (sprite?.parentElement?.tagName === 'A' ? sprite.parentElement : sprite ?? undefined);

/** A single cell across the table: a section's name, a footnote, or a spacer. */
type Full = { full: Element };
const isFull = (row: Element) => cellsOf(row).length === 1 && span(cellsOf(row)[0]!) > 1;
function fullRow({ full }: Full, columns: number): Element | undefined {
  if (!text(full)) return;
  const tag = full.tagName.toLowerCase();
  return make(full, 'tr', { class: tag === 'th' ? 'bp-group' : 'bp-note' }, make(full, tag, { colspan: String(columns) }, ...kids(full)));
}

/** A header cell, `hidden` for a column only search text needs. */
const header = (like: Node, label: string, hidden = false) => make(like, 'th', { class: hidden ? 'bp-hide' : undefined }, label);

function trainerTable(table: Element): Element | undefined {
  type Trainer = { sprite: Element; title: Element; details: Element; icons: Element[]; party: Element[] };
  const parsed: Array<Trainer | Full> = [];
  for (const row of rowsOf(table).slice(1)) {
    const cells = cellsOf(row);
    if (isFull(row)) { parsed.push({ full: cells[0]! }); continue; }
    const mon = cells.at(-1)!;
    if (!mon.querySelector('img') || mon.querySelectorAll('td').length < 3) return;
    if (cells.length === 1) {
      const above = parsed.at(-1);
      if (!above || !('party' in above)) return;
      above.party.push(mon);
      continue;
    }
    const [sprite, ...icons] = Array.from(cells[0]!.querySelectorAll('img'));
    const title = cells[0]!.querySelector('td > b');
    if (cells.length !== 2 || !sprite || !title) return;
    parsed.push({ sprite, title, details: title.parentElement!, icons, party: [mon] });
  }
  return make(table, 'table', { class: 'bp-list bp-trainers' },
    make(table, 'tr', { class: 'bp-head' }, header(table, 'Trainer'), header(table, 'Pokémon')),
    ...parsed.map((row) => ('full' in row ? fullRow(row, 2) : make(table, 'tr', {},
      make(table, 'td', {}, ...trainer(row)),
      make(table, 'td', {}, ...row.party.map(chip))))));
}

/** "Youngster Jonathon / Reward: $176 / notes" as the name over "Youngster · $176". */
function trainer({ sprite, title, details, icons }: { sprite: Element; title: Element; details: Element; icons: Element[] }): Node[] {
  const words = kids(title).filter((node) => !/^(BR|SUP)$/.test((node as Element).tagName));
  const link = (words[0] as Element | undefined)?.tagName === 'A' ? words[0] : undefined;
  const role = link && words.slice(1).some((node) => text(node)) ? link : undefined;
  const name = role ? words.slice(1) : words;
  const partner = Array.from(title.querySelectorAll('sup'));
  title.remove();

  const lines: Node[][] = [[]];
  for (const node of kids(details)) {
    if ((node as Element).tagName === 'BR') lines.push([]);
    else if (text(node)) lines.at(-1)!.push(node);
  }
  let reward: Node[] = [];
  const notes: Node[][] = partner.length ? [partner] : [];
  for (const line of lines) {
    const at = line.findIndex((node) => node.textContent!.includes('Reward:'));
    if (at >= 0) {
      line[at]!.textContent = line[at]!.textContent!.replace(/\s*Reward:\s*/, '');
      reward = line.slice(at);
      line.length = at;
    }
    if (line.length) notes.push(line);
  }

  const subtitle = make(title, 'div', { class: 'bp-sub' }, role as Element | undefined, ...(reward.length ? [role ? ' · ' : '', spoken(title, 'Reward: '), ...reward] : []));
  return [sprite, make(title, 'div', {}, make(title, 'div', { class: 'bp-name' }, ...name), subtitle,
    ...notes.map((line) => make(title, 'div', { class: 'bp-sub' }, ...line))), ...icons];
}

/** One party member of a trainer table: sprite, name and gender, level, and the item only if it holds one. */
function chip(cell: Element): Element {
  const sprite = linked(cell.querySelector('img'))!;
  const [, name, level, ...rest] = Array.from(cell.querySelectorAll('td'));
  const extra = rest.filter((td) => text(td) && text(td) !== 'No item');
  return make(cell, 'div', { class: 'bp-chip', 'data-line': '' }, sprite,
    make(cell, 'div', {}, make(cell, 'b', {}, ...kids(name)), ' ', make(cell, 'small', {}, ...kids(level)),
      ...extra.flatMap((td) => [' ', make(cell, 'small', {}, ...kids(td))])));
}

function itemTable(table: Element, own: Set<string>): Element | undefined {
  type Item = { lead: Element[]; where: Element; games: Element };
  const parsed: Array<Item | Full> = [];
  for (const row of rowsOf(table).slice(1)) {
    const cells = cellsOf(row);
    if (isFull(row)) { parsed.push({ full: cells[0]! }); continue; }
    if (cells.length < 3 || cells.some((cell) => cell.hasAttribute('rowspan'))) return;
    parsed.push({ lead: cells.slice(0, -2), where: cells.at(-2)!, games: cells.at(-1)! });
  }
  const oneVersion = saysNothing(parsed.flatMap((row) => ('full' in row ? [] : [text(row.games)])), own);
  return make(table, 'table', { class: 'bp-list bp-items' },
    make(table, 'tr', { class: 'bp-head' }, header(table, 'Item'), header(table, 'Location'), header(table, 'Games', oneVersion)),
    ...parsed.map((row) => {
      if ('full' in row) return fullRow(row, oneVersion ? 2 : 3);
      const icon = row.lead[0]!.querySelector('img') ?? undefined;
      icon?.remove();
      return make(table, 'tr', {},
        make(table, 'td', {}, icon, make(table, 'b', {}, ...row.lead.flatMap(kids).filter((node) => text(node) || (node as Element).tagName === 'IMG'))),
        make(table, 'td', {}, ...kids(row.where)),
        make(table, 'td', { class: oneVersion ? 'bp-hide' : undefined }, ...kids(row.games)));
    }));
}

/** More rate columns than this (Sword and Shield's nine weathers) become one list per Pokémon. */
const MAX_RATE_COLUMNS = 4;
const NO_RATE = /^(|-|0%)$/;

function wildTable(table: Element, own: Set<string>): Element | undefined {
  const [head, second, ...body] = rowsOf(table);
  if (!second) return;
  const columns = cellsOf(head!);
  const names = columns.map(text);
  const [games, location, levels, rate] = ['Games', 'Location', 'Levels', 'Rate'].map((label) => columns[names.indexOf(label)]);
  if (!games || !location || !levels || !rate || names.indexOf('Rate') !== columns.length - 1) return;
  const sub = cellsOf(second).length > 1 && cellsOf(second).every((cell) => cell.tagName === 'TH');
  const times = sub
    ? cellsOf(second).map((cell) => (cell.querySelector('img')?.getAttribute('alt') ?? text(cell)).replace('Morning', 'Morn'))
    : [''];
  /** Pokémon, and SOS allies where a game has them. */
  const lead = names.indexOf('Games');

  type Wild = { mons: Element[]; versions: Element[]; where: Element; level: Element; rates: Element[] };
  const parsed: Array<Wild | Full> = [];
  for (const row of sub ? body : [second, ...body]) {
    const cells = cellsOf(row);
    if (isFull(row)) { parsed.push({ full: cells[0]! }); continue; }
    let at = lead, covered = 0;
    while (at < cells.length && covered < span(games)) covered += span(cells[at++]!);
    const [where, level, ...rates] = cells.slice(at);
    if (covered !== span(games) || !level || !rates.length) return;
    if (sub ? rates.reduce((sum, cell) => sum + span(cell), 0) !== times.length : rates.length > 1) return;
    parsed.push({ mons: cells.slice(0, lead), versions: cells.slice(lead, at), where: where!, level, rates });
  }

  const marks = (row: Wild) => row.versions.map(text).filter(Boolean).join(' ');
  const oneVersion = saysNothing(parsed.flatMap((row) => ('full' in row ? [] : [marks(row)])), own);
  const listed = times.length > MAX_RATE_COLUMNS;
  const rateHeads = listed || !sub
    ? [header(table, 'Rate')]
    : times.map((time) => make(table, 'th', {}, spoken(table, 'Rate '), time));
  const shown = lead + (oneVersion ? 0 : 1) + 1 + rateHeads.length;
  const groupRow = (label: string) => make(table, 'tr', { class: 'bp-group' }, make(table, 'th', { colspan: String(shown) }, label));

  const rows: Element[] = [];
  let section = '', group = '';
  for (const row of parsed) {
    if ('full' in row) {
      if (row.full.tagName === 'TH') section = text(row.full);
      else rows.push(...[fullRow(row, shown)].filter((note) => note !== undefined));
      continue;
    }
    row.where.querySelectorAll('br').forEach((br) => br.replaceWith(' '));
    const where = text(row.where);
    // A section usually repeats the place ("Fishing" over "Fishing Old Rod"); name it once.
    const [a, b] = [section.toLowerCase(), where.toLowerCase()];
    const label = !section || b.startsWith(a) ? where : a.startsWith(b) ? section : `${section} · ${where}`;
    if (label !== group) rows.push(groupRow((group = label)));
    rows.push(make(table, 'tr', {},
      ...row.mons.map(monCell),
      make(table, 'td', { class: oneVersion ? 'bp-hide' : undefined }, marks(row)),
      make(table, 'td', { class: 'bp-hide' }, where),
      make(table, 'td', {}, ...kids(row.level)),
      ...rateCells(row.rates, times, listed)));
  }
  return make(table, 'table', { class: 'bp-grid' },
    make(table, 'tr', { class: 'bp-head' },
      ...names.slice(0, lead).map((name) => header(table, name)), header(table, 'Games', oneVersion), header(table, 'Location', true),
      header(table, 'Level'), ...rateHeads),
    ...rows);
}

/** One header column's cells in a row: a shard is an icon cell and a name cell under one "Shard" header. */
type Facts = Element[][];
const AILMENT_TYPES: Record<string, string> = { BRN: 'Fire', FRZ: 'Ice', PAR: 'Electric', PSN: 'Poison' };

/** Any other table of plain columns under one header row: the first column names the row, the rest sit beside it. */
function factTable(table: Element): Element | undefined {
  const rows = rowsOf(table);
  const head = rows.find((row) => !isFull(row));
  if (!head || table.querySelector('table, [rowspan]')) return;
  const columns = cellsOf(head);
  if (columns.length < 2 || columns.some((cell) => cell.tagName !== 'TH')) return;
  const width = columns.reduce((sum, cell) => sum + span(cell), 0);

  const parsed: Array<Facts | Full> = [];
  for (const row of rows) {
    if (row === head) continue;
    const cells = cellsOf(row);
    if (isFull(row)) { parsed.push({ full: cells[0]! }); continue; }
    if (cells.length !== width || cells.some((cell) => cell.tagName !== 'TD')) return;
    let at = 0;
    parsed.push(columns.map((column) => cells.slice(at, (at += span(column)))));
  }
  return factList(table, columns.map(text), parsed);
}

/** A Poké Mart box: a grid of little tables, each an icon and name over a price. */
function martTable(table: Element): Element | undefined {
  const [title, ...rows] = rowsOf(table);
  if (!title || !isFull(title)) return;
  const wares = rows.flatMap(cellsOf).filter((cell) => text(cell)).map((cell) => {
    const [top, price, ...more] = Array.from(cell.querySelectorAll('tr'), cellsOf);
    return top?.length === 2 && price?.length === 1 && !more.length ? [top, price] : undefined;
  });
  if (!wares.length || !wares.every((ware) => ware !== undefined)) return;
  return factList(table, ['Item', 'Price'], [{ full: cellsOf(title)[0]! }, ...wares]);
}

function factList(table: Element, names: string[], parsed: Array<Facts | Full>): Element {
  const part = (cells: Element[]) => {
    const parts: Element[] = [];
    let icon: Node[] = [];
    for (const cell of cells) {
      if (!text(cell) && cell.querySelector('img')) { icon = kids(cell); continue; }
      parts.push(make(table, 'span', { 'data-type': names[0] === 'Ailment' ? AILMENT_TYPES[text(cell)] ?? (/^[A-Z]{3}$/.test(text(cell)) ? 'Normal' : undefined) : undefined }, ...icon, ...kids(cell)));
      icon = [];
    }
    if (icon.length) parts.push(make(table, 'span', {}, ...icon));
    return parts.flatMap((el, i) => (i ? [' ', el] : [el]));
  };
  return make(table, 'table', { class: 'bp-list bp-facts' },
    make(table, 'tr', { class: 'bp-head' }, ...names.map((name) => header(table, name))),
    ...parsed.map((row) => ('full' in row ? fullRow(row, names.length) : make(table, 'tr', {},
      // Two columns explain themselves; with more, each later one is labelled.
      ...row.map((cells, i) => make(table, 'td', { 'data-label': i && names.length > 2 ? names[i] : undefined }, ...part(cells)))))));
}

/** Sprite beside the name (with its form, if any). */
function monCell(cell: Element): Element {
  const sprite = linked(cell.querySelector('img'));
  const words = cell.querySelector('table td') ?? cell;
  sprite?.remove();
  return make(cell, 'td', { class: 'bp-mon' }, sprite, make(cell, 'div', {}, ...kids(words)));
}

const rateChip = (cell: Element, value: string) => {
  const none = NO_RATE.test(value);
  return make(cell, 'span', { class: none ? 'bp-rate bp-none' : 'bp-rate', style: none ? undefined : `--p: ${value.match(/([\d.]+)%/)?.[1] ?? 0}` }, value || '0%');
};

function rateCells(rates: Element[], times: string[], listed: boolean): Element[] {
  const perTime = rates.flatMap((cell) => Array<Element>(span(cell)).fill(cell));
  const first = rates[0]!;
  // "One" and the like is not a chance that differs by time: it stays one cell across them.
  if (rates.length === 1 && !/%|^-?$/.test(text(first))) {
    return [make(first, 'td', { colspan: listed || times.length === 1 ? undefined : String(times.length) }, ...kids(first))];
  }
  if (listed) {
    const seen = perTime.slice(0, times.length).flatMap((cell, i) => (NO_RATE.test(text(cell)) ? [] : [make(cell, 'div', {}, rateChip(cell, `${times[i]} ${text(cell)}`))]));
    return [make(first, 'td', { class: 'bp-rates' }, ...seen)];
  }
  return perTime.slice(0, times.length).map((cell) => make(cell, 'td', {}, rateChip(cell, text(cell))));
}

/** A box or layout table holding only rebuilt tables: its title if it has one, then the tables, without the box. */
function unwrap(box: Element): void {
  const rebuilt = (el: Element) => /\bbp-(list|grid|title)\b/.test(el.getAttribute('class') ?? '');
  if (rebuilt(box)) return;
  const rows = rowsOf(box);
  const [top, ...others] = rows;
  const title = top && others.length && cellsOf(top).length === 1 && !top.querySelector('table') && text(top) ? cellsOf(top)[0] : undefined;
  const cells = (title ? others : rows).flatMap(cellsOf);
  // Line breaks and float clearers carry nothing.
  const inside = cells.flatMap((cell) => Array.from(cell.children)).filter((child) => text(child) || child.querySelector('img'));
  if (!inside.length || !inside.every(rebuilt) || cells.some((cell) => kids(cell).some((node) => node.nodeType === 3 && text(node)))) return;
  box.replaceWith(...(title ? [make(box, 'p', { class: 'bp-title' }, ...kids(title))] : []), ...inside);
}

/** A trainer's party card: a header, then a row per Pokémon with its moves as tiles coloured by type. */
function partyCard(box: Element): void {
  // `partygrid` is a tag battle: two trainers, two sprites.
  const trainer = box.querySelector('.partytrainer, .partygrid');
  const mons = Array.from(box.querySelectorAll('.PKMNbox'));
  if (!trainer || !mons.length) return;
  const parts = (name: string) => Array.from(trainer.querySelectorAll(`.${name}`));
  const joined = (els: Element[], between: string) => els.flatMap((el, i) => [i ? between : '', ...kids(el)]);
  const title = parts('partyclass').slice(0, 1).filter((el) => text(el) !== '').flatMap((el) => [...kids(el), ' ']);
  const where = parts('partylocation').filter((el) => text(el) !== '');
  const reward = trainer.querySelector('.partyreward b');
  const game = parts('partygame')[0];
  box.replaceWith(make(box, 'div', { class: 'bp-list bp-boss' },
    make(box, 'div', { class: 'bp-lead', 'data-line': '' },
      ...Array.from(trainer.querySelectorAll('.partyimage img')),
      make(box, 'div', {},
        make(box, 'div', { class: 'bp-name' }, ...title, ...joined(parts('partyname'), ' or ')),
        make(box, 'div', { class: 'bp-sub' }, ...joined(where, ' · '), game ? spoken(box, ` · ${text(game)}`) : undefined)),
      reward ? make(box, 'div', { class: 'bp-reward' }, spoken(box, 'Reward: '), ...kids(reward)) : undefined),
    ...mons.map(partyMon)));
}

/** Some cards write "fire" for "Fire". */
const typeName = (el: Element) => text(el).replace(/^./, (first) => first.toUpperCase());

function partyMon(mon: Element): Element {
  const part = (name: string) => mon.querySelector(`.${name}`);
  const types = Array.from(mon.querySelectorAll('.PKMNtypebox'));
  const held = part('PKMNheld');
  const line = (label: string, from: Element | null) => (from ? make(mon, 'div', { class: 'bp-sub' }, spoken(mon, `${label}: `), ...kids(from)) : undefined);
  return make(mon, 'div', { class: 'bp-row' },
    make(mon, 'div', { class: 'bp-who' },
      linked(part('PKMNartbox')?.querySelector('img')),
      make(mon, 'div', { 'data-line': '' },
        make(mon, 'div', { class: 'bp-name' }, ...kids(part('PKMNnamebox'))),
        make(mon, 'div', { class: 'bp-types' }, spoken(mon, 'Types: '), ...types.map((type) => make(mon, 'div', { 'data-type': typeName(type) }, ...kids(type)))),
        line('Ability', part('PKMNability')),
        held && text(held) !== 'None' ? line('Held item', held) : undefined)),
    make(mon, 'div', { class: 'bp-moves' }, ...Array.from(mon.querySelectorAll('.PKMNmovebox'), (move) => {
      const [name, type, category] = ['PKMNmovename', 'PKMNmovetype', 'PKMNmovecat'].map((part) => move.querySelector(`.${part}`));
      return make(mon, 'div', { class: 'bp-move', 'data-type': type ? typeName(type) : '', 'data-line': '' },
        make(mon, 'div', {}, ...kids(name!)),
        make(mon, 'div', { class: 'bp-sub' }, ...kids(type!), ...(category ? [' · ', ...kids(category)] : [])));
    })));
}
