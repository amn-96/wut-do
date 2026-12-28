import type { SavedAsset } from '@wutdo/core';

const THUMB_HEIGHT_PX = 360; // a tile's 2:3 art box is about 168 CSS px high, 336 device px on the Duo
const ROW_THUMB_PX = 88; // a list row's 44 CSS px square on the Duo

async function toWebp(source: CanvasImageSource, width: number, height: number, quality: number): Promise<SavedAsset> {
  const canvas = new OffscreenCanvas(width, height);
  const context = canvas.getContext('2d')!;
  context.imageSmoothingQuality = 'high';
  context.drawImage(source, 0, 0, width, height);
  const blob = await canvas.convertToBlob({ type: 'image/webp', quality });
  return { type: blob.type, bytes: new Uint8Array(await blob.arrayBuffer()) };
}

export async function makeThumb({ type, bytes }: SavedAsset): Promise<SavedAsset> {
  const bitmap = await createImageBitmap(new Blob([bytes as BlobPart], { type }), { resizeHeight: THUMB_HEIGHT_PX });
  return toWebp(bitmap, bitmap.width, bitmap.height, 0.85);
}

/** For a list row's square: `cover` fills it, `contain` fits inside. Takes SVG too, which `createImageBitmap` cannot read from a blob. */
export async function makeRowThumb({ type, bytes }: SavedAsset, fit: 'cover' | 'contain'): Promise<SavedAsset> {
  const url = URL.createObjectURL(new Blob([bytes as BlobPart], { type }));
  try {
    const image = new Image();
    image.src = url;
    await image.decode();
    const scale = (fit === 'cover' ? Math.max : Math.min)(ROW_THUMB_PX / image.naturalWidth, ROW_THUMB_PX / image.naturalHeight);
    return await toWebp(image, Math.round(image.naturalWidth * scale), Math.round(image.naturalHeight * scale), 0.8);
  } finally {
    URL.revokeObjectURL(url);
  }
}
