import type { GuideContent, GuideRef } from '../types';
import { fromBinaryJson, toBinaryJson } from './binaryJson';

/** One finished guide, images included, as a device uploads it to the hub (gzip of this as JSON, images as base64). */
export interface GuideArchive { format: 'wutdo-guide-archive'; version: 1; ref: GuideRef; content: GuideContent }

type Bytes = Uint8Array<ArrayBuffer>;

const FEED_BYTES = 256 * 1024;

export async function packArchive(ref: GuideRef, content: GuideContent): Promise<Bytes> {
  const archive: GuideArchive = { format: 'wutdo-guide-archive', version: 1, ref, content };
  const json = new Blob([toBinaryJson(archive)]);
  return new Uint8Array(await new Response(json.stream().pipeThrough(new CompressionStream('gzip'))).arrayBuffer());
}

/** `onProgress` counts compressed bytes fed to the decompressor. */
export async function unpackArchive(gz: Bytes, onProgress: (done: number, total: number) => void = () => {}): Promise<GuideArchive> {
  let fed = 0;
  const source = new ReadableStream<Bytes>({
    pull(controller) {
      if (fed >= gz.length) return controller.close();
      const next = gz.subarray(fed, fed + FEED_BYTES);
      fed += next.length;
      controller.enqueue(next);
      onProgress(fed, gz.length);
    },
  });
  const archive = fromBinaryJson(await new Response(source.pipeThrough(new DecompressionStream('gzip'))).text());
  if (archive?.format !== 'wutdo-guide-archive' || archive.version !== 1) throw new Error('Not a WutDo guide archive');
  return archive;
}
