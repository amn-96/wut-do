import type { ContentService, GuideRef } from '@wutdo/core';
import { guideKey } from '@wutdo/core';
import type { ReactNode } from 'react';
import { Icon } from './Icon';
import { Sheet } from './Sheet';
import { Empty, ProgressMeter, progressLabel, useDownloads } from './ui';

const DownloadRow = ({ guide, status, meter, children }: { guide: GuideRef; status: string; meter?: ReactNode; children: ReactNode }) => (
  <div className="row">
    <span className="row-main"><span className="row-title">{guide.title}</span><span className="row-meta">{status}</span>{meter}</span>
    {children}
  </div>
);

/** The download queue: what is running, waiting and failed. */
export function Downloads({ service, onAdd, onClose }: { service: ContentService; onAdd: () => void; onClose: () => void }) {
  const { current, queued, failed } = useDownloads(service);
  const cancel = (ref: GuideRef) => <button className="tonal" onClick={() => service.cancelDownload(ref)}>Cancel</button>;
  return (
    <Sheet title="Downloads" onClose={onClose}>
      {current && <DownloadRow guide={current.ref} status={progressLabel(current)} meter={<ProgressMeter {...current} />}>{cancel(current.ref)}</DownloadRow>}
      {queued.map((ref) => <DownloadRow key={guideKey(ref)} guide={ref} status="queued">{cancel(ref)}</DownloadRow>)}
      {failed.map((f) => (
        <DownloadRow key={guideKey(f.ref)} guide={f.ref} status={`failed: ${f.error}`}>
          <button className="tonal" onClick={() => void service.enqueue(f.ref, { refresh: f.refresh, fromHub: f.fromHub, libraryKey: f.libraryKey })}>Retry</button>
          <button className="icon-btn" onClick={() => service.dismissFailed(f.ref)} aria-label={`Dismiss ${f.ref.title}`}><Icon name="close" /></button>
        </DownloadRow>
      ))}
      {!current && !queued.length && !failed.length && <Empty icon="download" title="No downloads" />}
      <button className="tonal on" onClick={onAdd}><Icon name="add" />Add Game</button>
    </Sheet>
  );
}
