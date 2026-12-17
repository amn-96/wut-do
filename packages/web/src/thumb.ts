import type { SavedAsset } from '@game-guide-duo/core';

const THUMB_HEIGHT_PX = 360; // a tile's 2:3 art box is about 168 CSS px high, 336 device px on the Duo

export async function makeThumb({ type, bytes }: SavedAsset): Promise<SavedAsset> {
  const bitmap = await createImageBitmap(new Blob([bytes as BlobPart], { type }), { resizeHeight: THUMB_HEIGHT_PX });
  const canvas = new OffscreenCanvas(bitmap.width, bitmap.height);
  canvas.getContext('2d')!.drawImage(bitmap, 0, 0);
  const blob = await canvas.convertToBlob({ type: 'image/webp', quality: 0.85 });
  return { type: blob.type, bytes: new Uint8Array(await blob.arrayBuffer()) };
}
