import { ContentService, FetchHttpClient, type HubArchiveInfo, HubArchives, type SavedGuide, type ViewDoc, createProviders, guideKey } from '@wutdo/core';
import { useEffect, useState } from 'react';
import { GAMES, IndexedDbGuideStore, IndexedDbRecordStore, NOTES } from '../idbStore';
import { Reader } from '../Reader';
import type { Settings } from '../settings';
import { Notice, TopBar, useGuard } from '../ui';
import { api, savedKey } from './api';

// Providers only run their view hooks here: guides come from hub archives, never scraped in the browser (the Library links current archives only).
const providers = createProviders(new FetchHttpClient());
export const providerNames: Record<string, string> = Object.fromEntries(providers.map((provider) => [provider.id, provider.name]));

/** Same storage as the app, so a guide opened once is kept in this browser with its place and bookmarks. Same-origin calls carry the session cookie. */
const service = new ContentService(providers, new IndexedDbGuideStore(), {
  games: new IndexedDbRecordStore(GAMES),
  notes: new IndexedDbRecordStore(NOTES),
  hub: new HubArchives('', ''),
  hubFirst: true,
});

/** The reader's AI settings point at the hub's own model; the endpoint fills in key and model, and the session cookie (or admin key) authorizes the call. */
const hubAiSettings = { baseUrl: '/api/v1/ai/hub', model: 'hub' };

const back = () => (history.length > 1 ? history.back() : location.assign('/library'));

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
      const doc = await service.view(info.ref, { onProgress: (done, total) => setPercent(total ? Math.round((100 * done) / total) : 0) });
      setOpen({ title: info.ref.title, key: guideKey(info.ref), doc, saved: await service.savedGuide(guideKey(info.ref)) });
    });
  }, [provider, id]);
  if (open) return <Reader service={service} doc={open.doc} saved={open.saved} title={open.title} guideKey={open.key} settings={readerSettings} setSettings={keepAi} onBack={back} />;
  return (
    <main className="hub">
      <TopBar title="Opening guide" onBack={back} />
      <Notice err={err} onRetry={retry} />
      {!err && <span className="meter"><div style={{ width: `${percent}%` }} /></span>}
    </main>
  );
}
