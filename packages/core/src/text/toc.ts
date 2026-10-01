export interface TocEntry { title: string; line: number; level: 1 | 2 }

const DIVIDER = /^\s*[=\-_*~#]{4,}\s*$/;
const BANNER = /^\s*[=\-_*~#]{3,}\s*(.{3,60}?)\s*[=\-_*~#]{3,}\s*$/;
const NUMBERED = /^\s*(\d+(?:\.\d+){0,2})[.)]?\s+([A-Z][^\n]{2,58})$/;
const CAPS = /^\s*[A-Z0-9][A-Z0-9 '&:,./()-]{3,58}$/;

/**
 * Heuristic heading finder for classic TXT guides. Old guides are wildly inconsistent, so this
 * aims for useful-not-perfect. Anchors a candidate only where surrounding whitespace/dividers
 * make it look like a heading, which skips most in-paragraph numbered text and the contents list.
 */
export function detectToc(text: string): TocEntry[] {
  const lines = text.replace(/\r\n?/g, '\n').split('\n');
  const blank = (i: number) => i < 0 || i >= lines.length || lines[i]!.trim() === '';
  const out: TocEntry[] = [];
  const seen = new Set<string>();

  for (let i = 0; i < lines.length; i++) {
    const l = lines[i]!;
    let title: string | undefined;
    let level: 1 | 2 = 1;

    const banner = l.match(BANNER);
    if (banner) title = banner[1];
    else if (CAPS.test(l) && /[A-Z]{3}/.test(l) && blank(i - 1) && (blank(i + 1) || DIVIDER.test(lines[i + 1] ?? ''))) title = l.trim();
    else {
      const n = l.match(NUMBERED);
      if (n && blank(i - 1) && (blank(i + 1) || DIVIDER.test(lines[i + 1] ?? ''))) {
        title = `${n[1]} ${n[2]}`;
        level = n[1]!.includes('.') ? 2 : 1;
      }
    }
    if (!title) continue;
    const key = title.toLowerCase();
    // Contents lists repeat each title later as the real heading; keep the later occurrence.
    if (seen.has(key)) { const prev = out.findIndex((e) => e.title.toLowerCase() === key); if (prev >= 0) out.splice(prev, 1); }
    seen.add(key);
    out.push({ title, line: i, level });
  }
  return out;
}
