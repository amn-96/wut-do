import { type ContentService, parseBackup, serializeBackup } from '@wutdo/core';
import { Capacitor } from '@capacitor/core';
import { Directory, Encoding, Filesystem } from '@capacitor/filesystem';
import { Share } from '@capacitor/share';

const CHUNK = 1 << 20;

/** One bridge message carries the whole payload, so a 100 MB+ backup in a single writeFile runs the native side out of memory. */
async function writeInChunks(path: string, text: string): Promise<string> {
  const file = { path, directory: Directory.Cache, encoding: Encoding.UTF8 };
  const { uri } = await Filesystem.writeFile({ ...file, data: '' });
  for (let at = 0; at < text.length;) {
    let end = Math.min(at + CHUNK, text.length);
    if (end < text.length && /[\uD800-\uDBFF]/.test(text[end - 1]!)) end--;
    await Filesystem.appendFile({ ...file, data: text.slice(at, end) });
    at = end;
  }
  return uri;
}

/** Hands a text file to the user: the share sheet in the app (WebViews ignore download links), a file download in a browser. */
export async function shareFile(filename: string, text: string, type: string): Promise<void> {
  if (Capacitor.isNativePlatform()) {
    await Share.share({ title: filename, url: await writeInChunks(filename, text) });
    return;
  }
  const link = document.createElement('a');
  link.href = URL.createObjectURL(new Blob([text], { type }));
  link.download = filename;
  link.click();
  URL.revokeObjectURL(link.href);
}

const today = () => new Date().toISOString().slice(0, 10);

export async function exportBackup(service: ContentService, gameKeys?: string[], name = 'backup'): Promise<void> {
  await shareFile(`wutdo-${name.replace(/[^\w-]+/g, '-')}-${today()}.json`, serializeBackup(await service.exportGames(gameKeys)), 'application/json');
}

export const exportLog = (lines: string[]) => shareFile(`wutdo-log-${today()}.txt`, [navigator.userAgent, '', ...lines].join('\n'), 'text/plain');

export async function importBackup(service: ContentService, file: File): Promise<number> {
  return service.importBackup(parseBackup(await file.text()));
}
