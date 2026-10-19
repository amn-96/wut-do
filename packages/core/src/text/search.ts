export interface Match { item: number; start: number; end: number }

/**
 * Plain case-insensitive substring search over a list of strings (a guide's lines, or reflowed blocks). Literal on purpose: old
 * guides are built for Ctrl+F with search codes like [WK01], so no tokenizing or fuzziness.
 */
export function findMatches(items: readonly string[], query: string, limit = 5000): Match[] {
  const q = query.toLowerCase();
  if (!q.trim()) return [];
  const out: Match[] = [];
  for (let i = 0; i < items.length && out.length < limit; i++) {
    const s = items[i]!.toLowerCase();
    for (let at = s.indexOf(q); at >= 0 && out.length < limit; at = s.indexOf(q, at + q.length)) out.push({ item: i, start: at, end: at + q.length });
  }
  return out;
}
