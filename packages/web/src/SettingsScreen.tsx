import type { ContentService } from '@guide-shelf/core';
import { type ReactNode, useRef, useState } from 'react';
import { exportBackup, importBackup } from './backupFile';
import { Icon } from './Icon';
import { DEFAULT_FONT, SEED_HUES, type Settings } from './settings';
import { Segmented, Switch } from './ui';

const Row = ({ title, hint, children }: { title: string; hint?: string; children: ReactNode }) => (
  <div className="setting"><div><b>{title}</b>{hint && <small>{hint}</small>}</div>{children}</div>
);

const Section = ({ title, children }: { title: string; children: ReactNode }) => <section><h2>{title}</h2>{children}</section>;

export function SettingsPane({ service, settings, setSettings }: { service: ContentService; settings: Settings; setSettings: (s: Settings) => void }) {
  const [backupMsg, setBackupMsg] = useState('');
  const picker = useRef<HTMLInputElement>(null);
  const backup = async (fn: () => Promise<string>) => { try { setBackupMsg(await fn()); } catch (e) { setBackupMsg(`Failed: ${(e as Error).message}`); } };
  const set = (patch: Partial<Settings>) => setSettings({ ...settings, ...patch });
  const field = (label: string, value: string, on: (v: string) => void, type = 'text') => (
    <label className="outlined">{label}<input type={type} value={value} onChange={(e) => on(e.target.value)} /></label>
  );
  return (
    <main className="screen settings">
      <h1>Settings</h1>
      <Section title="Reading">
        <Row title="Text size" hint={`${settings.fontSize}px (default ${DEFAULT_FONT})`}>
          <input type="range" min={10} max={28} value={settings.fontSize} onChange={(e) => set({ fontSize: Number(e.target.value) })} aria-label="Text size" />
        </Row>
        <pre className="preview" style={{ fontSize: settings.fontSize }}>{'+--------+\n| Chrono |\n+--------+'}</pre>
        <Row title="Reader theme"><Segmented label="Reader theme" value={settings.readerTheme} onChange={(readerTheme) => set({ readerTheme })} options={[{ id: 'paper', label: 'Paper' }, { id: 'grey', label: 'Grey' }, { id: 'oled', label: 'OLED Black' }]} /></Row>
        <Row title="Reader bar"><Segmented label="Reader bar" value={settings.readerBar} onChange={(readerBar) => set({ readerBar })} options={[{ id: 'auto', label: 'Auto-hide' }, { id: 'always', label: 'Always' }, { id: 'hide', label: 'Hidden' }]} /></Row>
        <Row title="Multi-page guides"><Segmented label="Multi-page guides" value={settings.pageMode} onChange={(pageMode) => set({ pageMode })} options={[{ id: 'contents', label: 'Contents' }, { id: 'scroll', label: 'One scroll' }]} /></Row>
        <Row title="Reduce motion"><Switch checked={settings.reduceMotion} onChange={(reduceMotion) => set({ reduceMotion })} label="Reduce motion" /></Row>
      </Section>
      <Section title="Theme">
        <Row title="Mode"><Segmented label="Theme" value={settings.theme} onChange={(theme) => set({ theme })} options={[{ id: 'dark', label: 'Dark' }, { id: 'light', label: 'Light' }, { id: 'system', label: 'System' }]} /></Row>
        <Row title="Color">
          <div className="seeds" role="group" aria-label="Color">
            <button className="chip" disabled title="Needs the Android 12+ wallpaper palette plugin"><Icon name="palette" />Dynamic (Android 12+)</button>
            {(Object.keys(SEED_HUES) as Array<Settings['seed']>).map((seed) => (
              <button key={seed} className={`chip seed${seed === settings.seed ? ' on' : ''}`} aria-pressed={seed === settings.seed} onClick={() => set({ seed })}>
                <span className="dot" style={{ background: `hsl(${SEED_HUES[seed] ?? 40} 70% 60%)` }} />{seed}
              </button>
            ))}
          </div>
        </Row>
      </Section>
      <Section title="Library">
        <Row title="Backup" hint="Games with their guides, images, bookmarks and position; never settings or keys. Import merges into what is here.">
          <div className="seeds">
            <button className="tonal" onClick={() => backup(async () => { await exportBackup(service); return 'Exported.'; })}><Icon name="download" />Export</button>
            <button className="tonal" onClick={() => picker.current?.click()}><Icon name="upload" />Import</button>
          </div>
          <input ref={picker} type="file" accept=".json,application/json" hidden onChange={(e) => { const file = e.target.files?.[0]; e.target.value = ''; if (file) backup(async () => `Imported ${await importBackup(service, file)} game(s).`); }} />
        </Row>
        {backupMsg && <p className="note" role="status">{backupMsg}</p>}
        <Row title="Saved guides" hint="Removes every guide, image and bookmark saved on this device">
          <button className="text danger" onClick={() => { if (confirm('Delete all saved guides?')) service.clearLibrary(); }}>Delete all</button>
        </Row>
      </Section>
      <Section title="Sources and server">
        {field('Server URL', settings.serverUrl, (serverUrl) => set({ serverUrl }))}
      </Section>
      <details className="section">
        <summary><h2>Integrations (not wired up yet)</h2></summary>
        {field('AI base URL', settings.ai.baseUrl, (baseUrl) => set({ ai: { ...settings.ai, baseUrl } }))}
        {field('AI API key (optional)', settings.ai.apiKey, (apiKey) => set({ ai: { ...settings.ai, apiKey } }), 'password')}
        {field('AI model', settings.ai.model, (model) => set({ ai: { ...settings.ai, model } }))}
        {field('RetroAchievements username', settings.ra.username, (username) => set({ ra: { ...settings.ra, username } }))}
        {field('RetroAchievements Web API key', settings.ra.apiKey, (apiKey) => set({ ra: { ...settings.ra, apiKey } }), 'password')}
        <p className="note">Stored in localStorage for now. The Android build should move keys to the Keystore (docs/ARCHITECTURE.md).</p>
      </details>
      <Section title="About"><p className="note">Guide Shelf. Guides are fetched through the server above and saved on this device.</p></Section>
    </main>
  );
}
