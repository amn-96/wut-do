/** DOM parsing that works in browsers/Capacitor (DOMParser) and node (linkedom). */
export async function parseHtml(html: string): Promise<Document> {
  if (typeof DOMParser !== 'undefined') return new DOMParser().parseFromString(html, 'text/html');
  const { parseHTML } = await import('linkedom');
  return parseHTML(html).document as unknown as Document;
}

export function resolveUrl(href: string, base: string): string {
  return new URL(href, base).toString();
}

export function looksBlocked(status: number, text: string): boolean {
  return status === 403 || status === 429 || /cf-chl|Just a moment|Attention Required|<title>Security check/i.test(text.slice(0, 4000));
}
