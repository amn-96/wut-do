import type { ReadingPosition, SavedAsset } from '@game-guide-duo/core';
import { useCallback, useEffect, useMemo } from 'react';

/**
 * Where the reader was in a guide, in terms that survive font and layout changes: the source line for text guides, the page and
 * the fraction scrolled through it for site HTML (single-page HTML uses page 0). Saved per guide in its game record.
 */
export type Position = ReadingPosition;

/** A request to move a reader to a position (bookmark). `n` makes repeated jumps to the same spot distinct. */
export interface Jump { pos: Position; n: number }

/**
 * Object URL for a saved image, keyed by original URL (undefined if not saved). Made on first lookup: a Blob plus its URL costs ~2 ms
 * in Android WebView, so making all 700 of a big wiki guide's up front held its first page for 1.5 s. Revoked when the guide closes.
 */
export function useLocalUrls(assets?: Record<string, SavedAsset>): (url: string) => string | undefined {
  const made = useMemo(() => new Map<string, string>(), [assets]);
  useEffect(() => () => { made.forEach((u) => URL.revokeObjectURL(u)); made.clear(); }, [made]);
  return useCallback((url: string) => {
    const asset = assets?.[url];
    if (!asset) return undefined;
    if (!made.has(url)) made.set(url, URL.createObjectURL(new Blob([asset.bytes as BlobPart], { type: asset.type })));
    return made.get(url);
  }, [made, assets]);
}
