/** Android's download notification, over every kind of download: guides, the Pokédex and search models. */
import { Capacitor, registerPlugin } from '@capacitor/core';
import { type ContentService, guideKey } from '@wutdo/core';
import { dexState, subscribeDex } from './dexStore';
import { downloadState, subscribeDownload } from './localAi';
import { fmt, progressLabel } from './ui';

/** `DownloadNoticePlugin.java`. `show` holds a foreground service, which keeps downloads running in the background. */
interface DownloadNoticePlugin {
  show(notice: { title: string; text: string; done: number; total: number }): Promise<void>;
  /** Ends the service; a `title` leaves a notification behind. */
  finish(notice: { title?: string; text?: string }): Promise<void>;
}
const DownloadNotice = registerPlugin<DownloadNoticePlugin>('DownloadNotice');

interface Running { title: string; text: string; done: number; total: number }

/** The downloads seen since the queue was last empty, and what had already failed by then. Outlives a replaced `service`. */
let batch: { titles: Set<string>; stale: Set<string> } | undefined;
let shown = '';

export function watchDownloads(service: ContentService) {
  if (!Capacitor.isNativePlatform()) return () => {};
  const failures = () => {
    const dex = dexState().error, model = downloadState();
    return [
      ...service.downloads().failed.map((f) => ({ key: guideKey(f.ref), title: f.ref.title })),
      ...(dex ? [{ key: 'dex', title: 'Offline Pokédex' }] : []),
      ...(model?.error ? [{ key: model.name, title: 'Search model' }] : []),
    ];
  };
  const update = () => {
    const { current, queued } = service.downloads();
    const dex = dexState().progress, model = downloadState();
    const running: Running[] = [];
    if (current) running.push({ title: current.ref.title, text: progressLabel(current), done: current.done, total: current.total });
    else if (queued[0]) running.push({ title: queued[0].title, text: 'starting…', done: 0, total: 0 });
    if (dex) running.push({ title: 'Offline Pokédex', text: `${dex.done} / ${dex.total}`, ...dex });
    if (model && !model.error) running.push({ title: 'Search model', text: `${fmt(model.received)} / ${fmt(model.total)}`, done: model.received, total: model.total });

    const [first] = running;
    if (first) {
      batch ??= { titles: new Set(), stale: new Set(failures().map((f) => f.key)) };
      running.forEach((r) => batch!.titles.add(r.title));
      const waiting = running.length - 1 + queued.length - (current || !queued[0] ? 0 : 1);
      const notice = { ...first, text: waiting ? `${first.text} · +${waiting} more` : first.text };
      const line = JSON.stringify([notice.title, notice.text]);
      if (line !== shown) void DownloadNotice.show(notice);
      shown = line;
    } else if (batch) {
      const failed = failures().filter((f) => !batch!.stale.has(f.key)).map((f) => f.title);
      const names = (titles: string[]) => (titles.length === 1 ? titles[0]! : `${titles.length} downloads`);
      // On screen, the app itself shows what finished.
      void DownloadNotice.finish(failed.length ? { title: 'Download failed', text: names(failed) }
        : document.hidden ? { title: 'Download complete', text: names([...batch.titles]) } : {});
      batch = undefined;
      shown = '';
    }
  };
  const removers = [service.subscribeDownloads(update), subscribeDex(update), subscribeDownload(update)];
  update();
  return () => removers.forEach((remove) => remove());
}
