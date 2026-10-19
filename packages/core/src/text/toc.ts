/**
 * One entry of the guide's OWN table of contents. `line` is where that section starts in the text (0-based), or null when it
 * could not be located with confidence: the UI shows it un-linked rather than guessing.
 */
export interface TocEntry { title: string; level: 1 | 2; line: number | null; code?: string }

const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, '');
const letters = (s: string) => s.toLowerCase().replace(/[^a-z]+/g, '');
const DECOR = /^[\s\W_]*$/;
// Leader dots, either "....." or ". . . ."
const LEADER = /(\s?\.\s?){3,}/;
// A search code at the end of the line: [BNK01], [#1], CNTR, WK01, #sum
const CODE = /(?:\[([A-Za-z0-9#.]{2,8})\]|(?:\.\s?|\s{2,})([A-Z]{2,5}\d{0,3})|\s(#\w{1,4}))\s*$/;
// Leading numbering: "1.", "1.2", "1-A:", "III.", "A.", "1/", "1-", "-Section 3.", bullets
const NUMBER = /^\s*(?:-?Section\s+)?((?:\d+-[A-Z]{1,2}(?=[:.)\s])|\d+(?:\.\d+)*|[IVXivx]{1,5})(?=[.)\/:-]|\s)[.)\/:-]?|[A-Z][.)]|[-•*~])\s*/;

/**
 * Most classic TXT guides declare their own contents list (often with Ctrl+F search codes). This reads that list and finds where
 * each entry starts in the body. It never rewrites the text and never invents headings the author did not list; guides without a
 * declared list get no index (heading styles vary too much to infer reliably; see docs/ARCHITECTURE.md).
 */
export function declaredToc(text: string): TocEntry[] {
  const lines = text.replace(/\r\n?/g, '\n').split('\n');
  // The header line holds nothing but "Table of Contents"/"Contents"/"Index" and decoration ("Table of Contents - CTRL+F ..." too).
  const isHeader = (l: string) => l.trim().length <= 90 && (/^(tableof?contents|contents|index)$/.test(letters(l)) || (/^tableof?contents/.test(letters(l)) && !/contents\s*[.,]/i.test(l)));
  const head = lines.findIndex((l, i) => i < Math.max(400, lines.length * 0.4) && isHeader(l));
  if (head < 0) return [];

  const raw: Array<{ title: string; code?: string; num?: string; prefix?: string }> = [];
  let blanks = 0;
  let end = head + 1;
  for (; end < lines.length && end < head + 250; end++) {
    const l = lines[end]!;
    if (DECOR.test(l)) { if (!l.trim() && ++blanks >= 3 && raw.length >= 2) break; continue; }
    blanks = 0;
    // The body starts when the first entry shows up again as a heading (no leader dots).
    if (raw.length >= 2 && !LEADER.test(l) && isHeadingFor(l, raw[0]!.title, raw[0]!.num)) break;
    if (raw.length >= 2 && l.trim().length > 60 && /[a-z][.!?]\s*$/.test(l) && !LEADER.test(l)) break; // prose resumed
    const code = l.match(CODE);
    let title = l.replace(CODE, '').replace(LEADER, ' ').replace(/\.{2,}.*$/, '');
    const num = title.match(NUMBER);
    title = title.replace(NUMBER, '').replace(/\*+[A-Z !]+\*+/g, '').replace(/[-=~_*|\\/]{2,}/g, ' ').replace(/\s*(COMPLETED?|UNDER CONSTRUCTION|\(New!\))\s*$/i, '').replace(/[\s\-=~_*|:]+$/, '').trim();
    if (title.length < 2 || title.length > 70 || !/[A-Za-z]{2}/.test(title)) continue;
    raw.push({ title, code: code?.[1] ?? code?.[2] ?? code?.[3], num: num?.[1]?.replace(/[.)\/:-]$/, ''), prefix: /^[\dIVXivx]/.test(num?.[1] ?? '') ? num![1] : undefined });
  }
  if (raw.length < 2) return [];

  // Levels from numbering style, not indentation (roman numerals are often right-aligned): the first entry's style is level 1,
  // any other style (4.1 under 4.0, A. under II., 01) under III., bullets) is level 2.
  const top = style(raw[0]!.num);
  const out: TocEntry[] = [];
  let cursor = end; // the body starts at the line that ended the list
  for (const e of raw) {
    let line: number | null = null;
    if (e.code) {
      const re = new RegExp(`(?<![\\w#])${e.code.replace(/[.#]/g, (c) => `\\${c}`)}(?!\\w)`);
      for (let j = cursor; j < lines.length; j++) if (re.test(lines[j]!) && !LEADER.test(lines[j]!)) { line = j; break; }
    }
    // A heading that repeats the entry's number ("2-O: MAGUS' CASTLE") beats an earlier unnumbered mention ("ON TO MAGUS' CASTLE!").
    for (const strict of e.num && style(e.num) !== 'bullet' ? [true, false] : [false]) {
      if (line !== null) break;
      for (let j = cursor; j < lines.length; j++) {
        if (isHeadingFor(lines[j]!, e.title, e.num) && (strict ? numbered(lines[j]!, e.num!) : headingShaped(lines, j, e.num))) { line = j; break; }
      }
    }
    if (line === null && e.prefix) {
      // Same numbering as the list ("2-") with a reworded title ("2-///UNLOCKING THE CHRYSLER BUILDING///"): needs a shared word.
      const words = e.title.toLowerCase().match(/[a-z]{4,}/g) ?? [];
      for (let j = cursor; j < lines.length; j++) {
        const l = lines[j]!;
        if (l.trim().startsWith(e.prefix) && l.trim().length <= 70 && headingShaped(lines, j) && words.some((w) => l.toLowerCase().includes(w.slice(0, 4)))) { line = j; break; }
      }
    }
    if (line !== null) cursor = line + 1; // sections appear in the order the author listed them
    const level = style(e.num) === top ? 1 : 2;
    out.push({ title: e.title, level, line, ...(e.code ? { code: e.code } : {}) });
  }
  return out;
}

function style(num?: string): string {
  if (!num) return 'none';
  if (/^[-•*~]$/.test(num)) return 'bullet';
  if (/^\d+(\.0+)?$/.test(num)) return 'arabic';
  if (/^\d+(\.\d|-[A-Z])/.test(num)) return 'dotted';
  if (/^[ivx]+$/i.test(num)) return 'roman';
  return 'letter';
}

/** The line mentions the title and little else (spaced-out "I N T R O" counts). */
function isHeadingFor(line: string, title: string, num?: string): boolean {
  const t = norm(title);
  const l = norm(line);
  if (t.length < 2 || !l.includes(t)) return false;
  return l.length <= t.length + (num ? norm(num).length : 0) + 12;
}

/** Numbered like the contents entry, or standing alone and not a sentence. Rejects prose mentions ("...Ghul enemies."). */
function numbered(line: string, num: string): boolean {
  return new RegExp(`^[\\s\\W]*(?:Section\\s+|Part\\s+)?${num.replace(/[.\-]/g, (c) => `\\${c}`)}(?![\\w.])`, 'i').test(line);
}

function headingShaped(lines: string[], j: number, num?: string): boolean {
  const l = lines[j]!;
  if (num && numbered(l, num)) return true;
  if (/[a-z][.,;:]\s*$/.test(l)) return false;
  const around = (k: number) => k < 0 || k >= lines.length || DECOR.test(lines[k]!);
  return around(j - 1) || around(j + 1);
}
