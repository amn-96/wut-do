import type { ReadingPosition, SavedAsset } from '@guide-shelf/core';
import { useEffect, useMemo } from 'react';

/**
 * Where the reader was in a guide, in terms that survive font and layout changes: the source line for text guides, the page and
 * the fraction scrolled through it for site HTML (single-page HTML uses page 0). Per device, in localStorage.
 */
export type Position = ReadingPosition;

/** A request to move a reader to a position (bookmark). `n` makes repeated jumps to the same spot distinct. */
export interface Jump { pos: Position; n: number }

const KEY = 'guide-shelf.position';
const readAll = (): Record<string, Position> => { try { return JSON.parse(localStorage.getItem(KEY) ?? '{}'); } catch { return {}; } };

/** The saved position for a guide (read once per guide) and a debounced saver. */
export function usePosition(guideKey: string) {
  const initial = useMemo(() => readAll()[guideKey], [guideKey]);
  const save = useMemo(() => {
    let t: ReturnType<typeof setTimeout> | undefined;
    return (p: Position) => {
      clearTimeout(t);
      t = setTimeout(() => { try { localStorage.setItem(KEY, JSON.stringify({ ...readAll(), [guideKey]: p })); } catch { /* private mode */ } }, 400);
    };
  }, [guideKey]);
  return [initial, save] as const;
}

/** Object URLs for a guide's saved images, keyed by original URL. Revoked when the guide closes. */
export function useLocalUrls(assets?: Record<string, SavedAsset>): Map<string, string> {
  const urls = useMemo(() => new Map(Object.entries(assets ?? {}).map(([u, a]) => [u, URL.createObjectURL(new Blob([a.bytes as BlobPart], { type: a.type }))])), [assets]);
  useEffect(() => () => urls.forEach((u) => URL.revokeObjectURL(u)), [urls]);
  return urls;
}
