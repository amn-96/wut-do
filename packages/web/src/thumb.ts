import type { SavedAsset } from '@wutdo/core';

const ART_HEIGHT_PX = 512; // about twice a tile's art box (132 CSS px high, 264 device px on the Duo)
const ROW_THUMB_PX = 88; // a list row's 44 CSS px square on the Duo

/** WebP where the browser can write it. Safari cannot and hands back PNG, many times larger for a cover, so opaque art is JPEG there. */
async function encode(source: CanvasImageSource, width: number, height: number, quality: number, transparent = false): Promise<SavedAsset> {
  const canvas = new OffscreenCanvas(width, height);
  const context = canvas.getContext('2d')!;
  context.imageSmoothingQuality = 'high';
  context.drawImage(source, 0, 0, width, height);
  let blob = await canvas.convertToBlob({ type: 'image/webp', quality });
  if (blob.type !== 'image/webp' && !transparent) blob = await canvas.convertToBlob({ type: 'image/jpeg', quality });
  return { type: blob.type, bytes: new Uint8Array(await blob.arrayBuffer()) };
}

/** A game's cover as kept for its tile. */
export async function shrinkArt({ type, bytes }: SavedAsset): Promise<SavedAsset> {
  const bitmap = await createImageBitmap(new Blob([bytes as BlobPart], { type }));
  const scale = Math.min(1, ART_HEIGHT_PX / bitmap.height);
  return encode(bitmap, Math.round(bitmap.width * scale), Math.round(bitmap.height * scale), 0.85);
}

/** A guide image as saved: same pixels, lossy. */
export async function recompressImage({ type, bytes }: SavedAsset): Promise<SavedAsset> {
  const bitmap = await createImageBitmap(new Blob([bytes as BlobPart], { type }));
  return encode(bitmap, bitmap.width, bitmap.height, 0.85, true);
}

/** For a list row's square: `cover` fills it, `contain` fits inside. Takes SVG too, which `createImageBitmap` cannot read from a blob. */
export async function makeRowThumb({ type, bytes }: SavedAsset, fit: 'cover' | 'contain'): Promise<SavedAsset> {
  const url = URL.createObjectURL(new Blob([bytes as BlobPart], { type }));
  try {
    const image = new Image();
    image.src = url;
    await image.decode();
    const scale = (fit === 'cover' ? Math.max : Math.min)(ROW_THUMB_PX / image.naturalWidth, ROW_THUMB_PX / image.naturalHeight);
    return await encode(image, Math.round(image.naturalWidth * scale), Math.round(image.naturalHeight * scale), 0.8, fit === 'contain');
  } finally {
    URL.revokeObjectURL(url);
  }
}
