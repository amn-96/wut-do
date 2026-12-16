import { type ContentService, pairWithHub } from '@guide-shelf/core';
import { Capacitor } from '@capacitor/core';
import { type ReactNode, useRef, useState } from 'react';
import { exportBackup, importBackup } from './backupFile';
import { fetchLog } from './deviceHttp';
import { Icon } from './Icon';
import { PALETTES, type PaletteId, swatch } from './palette';
import { Sheet } from './Sheet';
import { FONT_MAX, FONT_MIN, type Settings, normalizeServerUrl } from './settings';
import { useSystemAccent } from './theme';
import { Choice, Field, READER_BGS, Toggle, TopBar } from './ui';

const Card = ({ title, children }: { title: string; children: ReactNode }) => <section className="card"><h2>{title}</h2><div className="card-body">{children}</div></section>;
export function SettingsPane({ service, settings, setSettings, onBack }: { service: ContentService; settings: Settings; setSettings: (s: Settings) => void; onBack: () => void }) {
  const [connection, setConnection] = useState(false);
  const [backupMsg, setBackupMsg] = useState('');
  const picker = useRef<HTMLInputElement>(null);
  const accent = useSystemAccent();
  const set = (patch: Partial<Settings>) => setSettings({ ...settings, ...patch });
  const backup = async (fn: () => Promise<string>) => { try { setBackupMsg(await fn()); } catch (e) { setBackupMsg(`Failed: ${(e as Error).message}`); } };
  const palettes = (group: string) => (Object.keys(PALETTES) as PaletteId[]).filter((id) => PALETTES[id].group === group).map((id) => ({ id, label: PALETTES[id].name, swatch: swatch(id, accent) }));
  const fixedMode = 'fixed' in PALETTES[settings.palette];
  const seconds = (key: 'chromeHideSec' | 'dimSec', label: string, choices: Array<[number, string]>) => (
    <Field label={label}><Choice label={label} cols={choices.length} value={String(settings[key])} onChange={(v) => set({ [key]: Number(v) })} options={choices.map(([n, text]) => ({ id: String(n), label: text }))} /></Field>
  );

  return (
    <>
      <TopBar title="Settings" onBack={onBack}>
        <button className="icon-btn" onClick={() => setConnection(true)} aria-label="Connection"><Icon name="wifi" /></button>
      </TopBar>
      <main className="screen settings">
        <Card title="Appearance">
          <Field label="Theme">
            <div className={fixedMode ? 'disabled' : ''}><Choice label="Theme" cols={3} value={fixedMode ? ('' as Settings['theme']) : settings.theme} onChange={(theme) => set({ theme })} options={[{ id: 'light', label: 'Light', icon: 'light_mode' }, { id: 'dark', label: 'Dark', icon: 'dark_mode' }, { id: 'system', label: 'System', icon: 'brightness_auto' }]} /></div>
          </Field>
          <div className="cols3">
            <Field label="Color"><Choice label="Material You" value={settings.palette} onChange={(palette) => set({ palette })} options={palettes('dynamic')} /></Field>
            <Field label="Pastel"><Choice label="Pastel" value={settings.palette} onChange={(palette) => set({ palette })} options={palettes('pastel')} /></Field>
            <Field label="Monochrome"><Choice label="Monochrome" value={settings.palette} onChange={(palette) => set({ palette })} options={palettes('mono')} /></Field>
          </div>
          <Field label="Layout (preview)"><Choice label="Layout" cols={4} value={settings.layout} onChange={(layout) => set({ layout })} options={[{ id: 'current', label: 'Current' }, { id: 'flush', label: 'Flush' }, { id: 'material', label: 'Material' }, { id: 'floating', label: 'Floating' }]} /></Field>
          <Field label="Reader background"><Choice label="Reader background" cols={3} value={settings.readerTheme} onChange={(readerTheme) => set({ readerTheme })} options={[...READER_BGS]} /></Field>
        </Card>
        <Card title="Performance">
          <Toggle label="Low Performance Mode" checked={settings.lowPerf} onChange={(lowPerf) => set({ lowPerf })} />
          <Toggle label="Reduce motion" checked={settings.reduceMotion} onChange={(reduceMotion) => set({ reduceMotion })} />
        </Card>
        <Card title="Reading">
          <Field label="Text size">
            <div className="stepper">
              <button className="step" onClick={() => set({ fontSize: Math.max(FONT_MIN, settings.fontSize - 1) })} aria-label="Smaller text">A</button>
              <span className="value">{settings.fontSize}<small>px</small></span>
              <button className="step big" onClick={() => set({ fontSize: Math.min(FONT_MAX, settings.fontSize + 1) })} aria-label="Larger text">A</button>
            </div>
          </Field>
          <Field label="Reader bar"><Choice label="Reader bar" cols={3} value={settings.readerBar} onChange={(readerBar) => set({ readerBar })} options={[{ id: 'auto', label: 'Auto-hide' }, { id: 'always', label: 'Always' }, { id: 'hide', label: 'Hidden' }]} /></Field>
          <div className="cols2">
            <Field label="Options panel side"><Choice label="Options panel side" cols={2} value={settings.panelSide} onChange={(panelSide) => set({ panelSide })} options={[{ id: 'left', label: 'Left', icon: 'dock_to_right' }, { id: 'right', label: 'Right', icon: 'dock_to_left' }]} /></Field>
            <Field label="Multi-page guides"><Choice label="Multi-page guides" cols={2} value={settings.pageMode} onChange={(pageMode) => set({ pageMode })} options={[{ id: 'contents', label: 'Pages' }, { id: 'scroll', label: 'Scroll' }]} /></Field>
          </div>
        </Card>
        <Card title="Screen protection">
          {seconds('chromeHideSec', 'Hide controls after', [[0, 'Never'], [5, '5 s'], [10, '10 s'], [30, '30 s']])}
          {seconds('dimSec', 'Dim screen after', [[0, 'Never'], [30, '30 s'], [60, '1 min'], [120, '2 min'], [300, '5 min']])}
        </Card>
        <Card title="Library">
          <div className="actions">
            <button className="tonal" onClick={() => backup(async () => { await exportBackup(service); return 'Exported.'; })}><Icon name="download" />Export</button>
            <button className="tonal" onClick={() => picker.current?.click()}><Icon name="upload" />Import</button>
            <button className="text danger" onClick={() => { if (confirm('Delete all saved guides?')) service.clearLibrary(); }}><Icon name="delete" />Delete all</button>
          </div>
          <input ref={picker} type="file" accept=".json,application/json" hidden onChange={(e) => { const file = e.target.files?.[0]; e.target.value = ''; if (file) backup(async () => `Imported ${await importBackup(service, file)} game(s).`); }} />
          {backupMsg && <p className="note" role="status">{backupMsg}</p>}
        </Card>
      </main>
      {connection && <ConnectionSheet settings={settings} set={set} onClose={() => setConnection(false)} />}
    </>
  );
}

function ConnectionSheet({ settings, set, onClose }: { settings: Settings; set: (patch: Partial<Settings>) => void; onClose: () => void }) {
  const [msg, setMsg] = useState('');
  const [showKey, setShowKey] = useState(false);
  const [code, setCode] = useState('');
  const [deviceName, setDeviceName] = useState(Capacitor.isNativePlatform() ? 'Android device' : 'Browser');
  const pair = async () => {
    setMsg('Pairing...');
    try {
      const { key } = await pairWithHub(normalizeServerUrl(settings.serverUrl), code, deviceName);
      set({ serverApiKey: key });
      setCode('');
      setMsg('Paired. This device now has its own key.');
    } catch (e) {
      setMsg((e as Error).message);
    }
  };
  const test = async () => {
    setMsg('Testing...');
    try {
      const res = await fetch(`${normalizeServerUrl(settings.serverUrl)}/api/v1/health`, { headers: { authorization: `Bearer ${settings.serverApiKey}` } });
      setMsg({ 200: 'Connected.', 401: 'Server reached, but the API key was rejected.', 429: 'Too many failed attempts from this network; wait 10 minutes.' }[res.status] ?? `Server answered ${res.status}.`);
    } catch {
      setMsg("Can't reach the server.");
    }
  };
  return (
    <Sheet title="Connection" onClose={onClose}>
      <div className="connection">
        <Field label="Server URL">
          <input className="input" value={settings.serverUrl} onChange={(e) => set({ serverUrl: e.target.value })} onBlur={() => set({ serverUrl: normalizeServerUrl(settings.serverUrl) })} inputMode="url" autoCapitalize="off" autoCorrect="off" spellCheck={false} />
        </Field>
        <Field label="API key">
          <div className="input with-btn">
            <input type={showKey ? 'text' : 'password'} value={settings.serverApiKey} onChange={(e) => set({ serverApiKey: e.target.value.trim() })} autoCapitalize="off" autoCorrect="off" spellCheck={false} />
            <button className="icon-btn" onClick={() => setShowKey(!showKey)} aria-label={showKey ? 'Hide key' : 'Show key'}><Icon name={showKey ? 'visibility_off' : 'visibility'} /></button>
          </div>
        </Field>
        <Field label="Pairing code">
          <div className="input with-btn">
            <input value={code} onChange={(e) => setCode(e.target.value)} autoCapitalize="characters" autoCorrect="off" spellCheck={false} />
            <button className="icon-btn" disabled={!settings.serverUrl || !code.trim() || !deviceName.trim()} onClick={pair} aria-label="Pair"><Icon name="link" /></button>
          </div>
        </Field>
        <Field label="Device name">
          <input className="input" value={deviceName} onChange={(e) => setDeviceName(e.target.value)} maxLength={64} autoCorrect="off" spellCheck={false} />
        </Field>
        {Capacitor.isNativePlatform() && (
          <Field label="Fetch mode"><Choice label="Fetch mode" cols={2} value={settings.fetchMode} onChange={(fetchMode) => set({ fetchMode })} options={[{ id: 'device', label: 'On device', icon: 'smartphone' }, { id: 'server', label: 'Server only', icon: 'dns' }]} /></Field>
        )}
        <div className="actions">
          <button className="filled" disabled={!settings.serverUrl} onClick={test}><Icon name="network_check" />Test connection</button>
          {msg && <span className="note" role="status">{msg}</span>}
        </div>
        {Capacitor.isNativePlatform() && <details><summary>Fetch log</summary><pre className="note">{fetchLog.join('\n') || 'Nothing fetched yet.'}</pre></details>}
      </div>
    </Sheet>
  );
}
