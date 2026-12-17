import { type ContentService, parseBackup, serializeBackup } from '@game-guide-duo/core';
import { Capacitor } from '@capacitor/core';
import { Directory, Encoding, Filesystem } from '@capacitor/filesystem';
import { Share } from '@capacitor/share';

/** Hands a text file to the user: the share sheet in the app (WebViews ignore download links), a file download in a browser. */
export async function shareFile(filename: string, text: string, type: string): Promise<void> {
  if (Capacitor.isNativePlatform()) {
    const { uri } = await Filesystem.writeFile({ path: filename, data: text, directory: Directory.Cache, encoding: Encoding.UTF8 });
    await Share.share({ title: filename, url: uri });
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
  await shareFile(`game-guide-duo-${name.replace(/[^\w-]+/g, '-')}-${today()}.json`, serializeBackup(await service.exportGames(gameKeys)), 'application/json');
}

export const exportLog = (lines: string[]) => shareFile(`game-guide-duo-log-${today()}.txt`, [navigator.userAgent, '', ...lines].join('\n'), 'text/plain');

export async function importBackup(service: ContentService, file: File): Promise<number> {
  return service.importBackup(parseBackup(await file.text()));
}
