/** In-document find for site HTML (frames, joined pages). Literal, case-insensitive, per text node. */

function textNodes(root: Node): Text[] {
  const d = root.ownerDocument ?? (root as Document);
  const w = d.createTreeWalker(root, 4 /* SHOW_TEXT */, { acceptNode: (n) => (n.parentElement?.closest('script, style, mark.gs-hit') ? 2 : 1) });
  const out: Text[] = [];
  while (w.nextNode()) out.push(w.currentNode as Text);
  return out;
}

export function clearMarks(d: Document) {
  d.querySelectorAll('mark.gs-hit').forEach((m) => {
    const p = m.parentNode!;
    p.replaceChild(d.createTextNode(m.textContent ?? ''), m);
    p.normalize();
  });
}

/** Wrap every match in `<mark class="gs-hit">`, in document order. Clears previous marks first. */
export function markAll(d: Document, query: string): HTMLElement[] {
  clearMarks(d);
  const q = query.toLowerCase();
  if (!q.trim() || !d.body) return [];
  const out: HTMLElement[] = [];
  for (let node of textNodes(d.body)) {
    for (let at = node.data.toLowerCase().indexOf(q); at >= 0; at = node.data.toLowerCase().indexOf(q)) {
      const hit = node.splitText(at);
      node = hit.splitText(q.length);
      const m = d.createElement('mark');
      m.className = 'gs-hit';
      hit.parentNode!.replaceChild(m, hit);
      m.appendChild(hit);
      out.push(m);
    }
  }
  return out;
}

/** Same matching rules as markAll, without touching a live document (used to count matches on pages not shown). */
export function countMatches(html: string, query: string): number {
  const q = query.toLowerCase();
  if (!q.trim()) return 0;
  const d = new DOMParser().parseFromString(html, 'text/html');
  let n = 0;
  for (const t of textNodes(d.body)) { const s = t.data.toLowerCase(); for (let at = s.indexOf(q); at >= 0; at = s.indexOf(q, at + q.length)) n++; }
  return n;
}

/** Index (among all matches of `query` in `html`, as `countMatches` counts them) of the first one inside an element matching `selector`, or -1. */
export function firstMatchUnder(html: string, query: string, selector: string): number {
  const q = query.toLowerCase();
  if (!q.trim()) return -1;
  const d = new DOMParser().parseFromString(html, 'text/html');
  let n = 0;
  for (const t of textNodes(d.body)) {
    const s = t.data.toLowerCase();
    for (let at = s.indexOf(q); at >= 0; at = s.indexOf(q, at + q.length)) {
      if (t.parentElement?.closest(selector)) return n;
      n++;
    }
  }
  return -1;
}

/** Make the current hit visible: reveal a spoiler it sits in, flag it as current. */
export function focusMark(marks: HTMLElement[], i: number): HTMLElement | undefined {
  marks.forEach((m, k) => m.classList.toggle('gs-cur', k === i));
  const m = marks[i];
  m?.closest('.gs-spoiler')?.classList.add('gs-shown');
  return m;
}
