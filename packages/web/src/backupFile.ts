import { type ContentService, parseBackup, serializeBackup } from '@guide-shelf/core';
import { Capacitor } from '@capacitor/core';
import { Directory, Encoding, Filesystem } from '@capacitor/filesystem';
import { Share } from '@capacitor/share';

/** Hands a backup to the user: the share sheet in the app (WebViews ignore download links), a file download in a browser. */
export async function exportBackup(service: ContentService, gameKeys?: string[], name = 'backup'): Promise<void> {
  const text = serializeBackup(await service.exportGames(gameKeys));
  const filename = `guide-shelf-${name.replace(/[^\w-]+/g, '-')}-${new Date().toISOString().slice(0, 10)}.json`;
  if (Capacitor.isNativePlatform()) {
    const { uri } = await Filesystem.writeFile({ path: filename, data: text, directory: Directory.Cache, encoding: Encoding.UTF8 });
    await Share.share({ title: filename, url: uri });
    return;
  }
  const link = document.createElement('a');
  link.href = URL.createObjectURL(new Blob([text], { type: 'application/json' }));
  link.download = filename;
  link.click();
  URL.revokeObjectURL(link.href);
}

export async function importBackup(service: ContentService, file: File): Promise<number> {
  return service.importBackup(parseBackup(await file.text()));
}
