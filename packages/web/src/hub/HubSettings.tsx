import { useState } from 'react';
import { AppearanceFields } from '../Appearance';
import { Icon } from '../Icon';
import type { Settings } from '../settings';
import { Card, Notice, useGuard } from '../ui';
import { type Session, type Tunables, api, usePoll } from './api';

const TUNABLES: Array<[keyof Tunables, string]> = [
  ['cachePageTtlHours', 'Page cache lifetime (hours)'],
  ['cacheImageTtlHours', 'Image cache lifetime (hours)'],
  ['browserImageConcurrency', 'Parallel image fetches per Cloudflare host'],
  ['browserIdleMs', 'Close idle Chromium after (ms)'],
  ['ratePerMin', 'Requests per minute (per key and IP)'],
  ['rateBurst', 'Request burst'],
];

const INTEGRATIONS = [['romm', 'RomM'], ['ra', 'RetroAchievements'], ['sgdb', 'SteamGridDB'], ['ai', 'AI']] as const;

function Runtime() {
  const stored = usePoll<Tunables>('/settings', 60_000);
  const [draft, setDraft] = useState<Partial<Record<keyof Tunables, string>>>({});
  const { err, guard, retry } = useGuard();
  const save = () => guard(async () => {
    await api('/settings', { method: 'PUT', body: Object.fromEntries(Object.entries(draft).map(([name, text]) => [name, Number(text)])) });
    setDraft({});
    await stored.reload();
  });
  return (
    <Card title="Server">
      <Notice err={err || stored.error} onRetry={err ? retry : undefined} />
      {stored.value && TUNABLES.map(([name, label]) => (
        <label key={name} className="outlined">{label}<input type="number" value={draft[name] ?? stored.value![name]} onChange={(e) => setDraft({ ...draft, [name]: e.target.value })} /></label>
      ))}
      <div className="actions"><button className="filled" disabled={!Object.keys(draft).length} onClick={save}>Save</button></div>
    </Card>
  );
}

export function HubSettings({ session, settings, setSettings, onChangeKey }: { session: Session; settings: Settings; setSettings: (s: Settings) => void; onChangeKey: () => void }) {
  return (
    <>
      <Runtime />
      <Card title="Integrations">
        <div>
          {INTEGRATIONS.map(([id, name]) => (
            <div key={id} className="row">
              <span className="row-main"><span className="row-title">{name}</span></span>
              <span className={`chip${session[id] ? ' ok' : ''}`}>{session[id] ? 'On' : 'Off'}</span>
            </div>
          ))}
        </div>
      </Card>
      <Card title="Appearance">
        <AppearanceFields settings={settings} set={(patch) => setSettings({ ...settings, ...patch })} materialYou={false} />
      </Card>
      <Card title="Admin key">
        <div className="actions"><button className="tonal" onClick={onChangeKey}><Icon name="key" />Change key</button></div>
      </Card>
    </>
  );
}
