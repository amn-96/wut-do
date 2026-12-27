import { ContentService, FetchHttpClient, type HubArchiveInfo, HubArchives, HubSync, type SavedGuide, type ViewDoc, createProviders, guideKey } from '@wutdo/core';
import { useEffect, useState } from 'react';
import { IndexedDbGuideStore } from '../idbStore';
import { Reader } from '../Reader';
import type { Settings } from '../settings';
import { Notice, TopBar, useGuard } from '../ui';
import { HubRecordStore, api, savedKey } from './api';

// Providers only run their view hooks here: guides come from hub archives, never scraped in the browser (the Library links current archives only).
const providers = createProviders(new FetchHttpClient());
export const providerNames: Record<string, string> = Object.fromEntries(providers.map((provider) => [provider.id, provider.name]));

/** The app's records (place, bookmarks, summaries) are kept on the hub; guide bodies are cached in this browser. Same-origin calls carry the session cookie. */
const service = new ContentService(providers, new IndexedDbGuideStore(), {
  games: new HubRecordStore('games'),
  notes: new HubRecordStore('notes'),
  hub: new HubArchives('', ''),
  sync: new HubSync('', savedKey()),
  syncRecords: new HubRecordStore('sync'),
  hubFirst: true,
});

/** The reader's AI settings point at the hub's own model; the endpoint fills in key and model, and the session cookie (or admin key) authorizes the call. */
const hubAiSettings = { baseUrl: '/api/v1/ai/hub', model: 'hub' };

const LEAVE_WAIT_MS = 1_500;
/** Leaving the page would cut off the sync, so it gets a moment first. */
const back = async (synced?: Promise<void>) => {
  await Promise.race([synced, new Promise((resolve) => setTimeout(resolve, LEAVE_WAIT_MS))]);
  (history.length > 1 ? history.back() : location.assign('/library'));
};

export function HubReader({ provider, id, settings, setSettings, hubAi }: { provider: string; id: string; settings: Settings; setSettings: (s: Settings) => void; hubAi: boolean }) {
  const readerSettings = { ...settings, ai: hubAi ? { ...hubAiSettings, apiKey: savedKey() || 'session' } : { baseUrl: '', apiKey: '', model: '' } };
  const keepAi = (next: Settings) => setSettings({ ...next, ai: settings.ai });
  const [open, setOpen] = useState<{ title: string; key: string; doc: ViewDoc; saved?: SavedGuide }>();
  const [percent, setPercent] = useState(0);
  const { err, guard, retry } = useGuard();
  useEffect(() => {
    void guard(async () => {
      const info = (await api<HubArchiveInfo[]>('/archives')).find((archive) => archive.ref.provider === provider && archive.ref.id === id);
      if (!info) throw new Error('This hub has no archive of that guide.');
      const { doc, saved } = await service.openGuide(info.ref, { onProgress: (done, total) => setPercent(total ? Math.round((100 * done) / total) : 0) });
      setOpen({ title: info.ref.title, key: guideKey(info.ref), doc, saved });
    });
  }, [provider, id]);
  if (open) return <Reader service={service} doc={open.doc} saved={open.saved} title={open.title} guideKey={open.key} settings={readerSettings} setSettings={keepAi} onBack={back} />;
  return (
    <main className="hub">
      <TopBar title="Opening guide" onBack={() => void back()} />
      <Notice err={err} onRetry={retry} />
      {!err && <span className="meter"><div style={{ width: `${percent}%` }} /></span>}
    </main>
  );
}
