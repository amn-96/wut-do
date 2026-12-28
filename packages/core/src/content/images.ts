import type { ByteHttpClient, HttpClient, SavedAsset } from '../types';
import type { RecordStore } from './game';

export interface CachedImage { key: string; url: string; image: SavedAsset }

/** Undefined when the URL does not answer with an image. */
export async function fetchImage(http: ByteHttpClient | HttpClient, url: string): Promise<SavedAsset | undefined> {
  const res = await http.getBytes!(url);
  const type = res.type.split(';')[0]!.trim().toLowerCase();
  return res.status < 400 && type.startsWith('image/') ? { type, bytes: res.bytes } : undefined;
}

/** The image at `url`, shrunk and saved under `key` so it is fetched once; a changed URL replaces it, so there is one copy per key. */
export async function cachedImage(store: RecordStore<CachedImage> & { get(key: string): Promise<CachedImage | undefined> }, http: ByteHttpClient, key: string, url: string, shrink: (image: SavedAsset) => Promise<SavedAsset>): Promise<SavedAsset | undefined> {
  const kept = await store.get(key);
  if (kept?.url === url) return kept.image;
  const full = await fetchImage(http, url);
  if (!full) return undefined;
  const image = await shrink(full);
  await store.put({ key, url, image });
  return image;
}
