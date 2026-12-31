import { type ArtProvider, type Backend, type ContentService, DEFAULT_SUMMARY_PROMPT, type DeviceAi, GENERIC_MODEL, type StorageUse, installedBackends, installedModels, missingEngine, npuModelFor, CHECK_COUNT, pairWithHub, fetchHub, reconnectHub } from '@wutdo/core';
import { Browser } from '@capacitor/browser';
import { Capacitor } from '@capacitor/core';
import { Fragment, type Dispatch, type ReactNode, type SetStateAction, useEffect, useRef, useState } from 'react';
import { exportBackup, exportLog, importBackup } from './backupFile';
import { ask, embedTexts, hubReached, lastAiRequest } from './ai';
import { fetchLog } from './deviceHttp';
import { api } from './hub/api';
import { hosted } from './hubLink';
import { Icon } from './Icon';
import { type SpeedRun, RUNTIMES, activeBackend, cancelDownload, downloadModels, downloadRuntimes, downloading, modelBytes, onDevice, removeModel, removeRuntimes, speedLine, speedTest, testNpu, useDeviceAi, useDownload } from './localAi';
import appVersion from '../../../VERSION?raw';
import pokeapiLicense from './pokeapi-license.txt?raw';
import { raClient } from './ra';
import { rommClient } from './romm';
import { steamGridDbClient } from './steamGridDb';
import { AppearanceFields } from './Appearance';
import { Sheet } from './Sheet';
import { SearchStores } from './SearchStores';
import { FONT_MAX, FONT_MIN, type HubAccounts, type Settings, normalizeServerUrl } from './settings';
import { Card, Choice, Field, Notice, ProgressMeter, READER_BGS, Select, StorageParts, Toggle, TopBar, fmt, useGuard } from './ui';

const WARN_AT = 0.8; // of the storage quota

interface LibraryStorage { use: StorageUse; used: number; quota: number }

/** Measured again when `refresh` changes. */
function useLibraryStorage(service: ContentService, refresh: unknown) {
  const [storage, setStorage] = useState<LibraryStorage>();
  useEffect(() => {
    (async () => {
      // `navigator.storage` is absent on plain http pages.
      const { usage: used = 0, quota = 0 } = (await navigator.storage?.estimate()) ?? {};
      const models = await modelBytes();
      setStorage({ use: { ...(await service.storageUse(undefined, used)), models }, used: used + (models ?? 0), quota });
    })();
  }, [service, refresh]);
  return storage;
}

function StorageBreakdown({ use, used, quota }: LibraryStorage) {
  const pct = quota > 0 ? used / quota : 0;
  return (
    <>
      {quota > 0 && <>
        <p className="row-meta">{fmt(used)} of {fmt(quota)} used</p>
        <div className={`meter${pct >= WARN_AT ? ' warn' : ''}`}><div style={{ width: `${Math.max(1, pct * 100)}%` }} /></div>
      </>}
      <StorageParts use={use} />
    </>
  );
}
export type SettingsView = 'settings' | 'appearance' | 'hub' | 'integrations' | 'metadata' | 'aiProviders' | 'aiPrompts' | 'about';

/** Each page lists the pages under it, in this order. */
export const PAGES: Record<SettingsView, { title: string; icon?: string; parent: SettingsView | 'home' }> = {
  settings: { title: 'Settings', parent: 'home' },
  appearance: { title: 'Appearance', icon: 'palette', parent: 'settings' },
  hub: { title: 'Hub', icon: 'dns', parent: 'settings' },
  integrations: { title: 'Integrations', icon: 'extension', parent: 'settings' },
  about: { title: 'About', icon: 'info', parent: 'settings' },
  metadata: { title: 'Metadata Providers', icon: 'image', parent: 'integrations' },
  aiProviders: { title: 'AI Providers', icon: 'smart_toy', parent: 'integrations' },
  aiPrompts: { title: 'AI prompts', icon: 'auto_awesome', parent: 'aiProviders' },
};

interface PageProps {
  service: ContentService;
  settings: Settings;
  setSettings: Dispatch<SetStateAction<Settings>>;
  /** The hub's integration accounts; empty when not paired, or the hub has none. */
  hubAccounts: HubAccounts;
  onSignOut: () => Promise<void>;
  onOpen: (view: SettingsView) => void;
  onBack: () => void;
}

const NavRow = ({ icon, title, onClick }: { icon: string; title: string; onClick: () => void }) => (
  <button className="row" onClick={onClick}>
    <Icon name={icon} />
    <span className="row-main"><span className="row-title">{title}</span></span>
    <Icon name="chevron_right" />
  </button>
);

/** The settings menu and the pages under it. */
export function SettingsPage({ view, ...props }: PageProps & { view: SettingsView }) {
  const { settings, setSettings, hubAccounts, onOpen, onBack } = props;
  const set = (patch: Partial<Settings>) => setSettings((s) => ({ ...s, ...patch }));
  const under = (Object.keys(PAGES) as SettingsView[]).filter((page) => PAGES[page].parent === view);
  return (
    <>
      <TopBar title={PAGES[view].title} onBack={onBack} />
      <main className="screen settings">
        {view === 'appearance' && <AppearancePage settings={settings} set={set} />}
        {view === 'hub' && (hosted ? <SignOutCard settings={settings} set={set} onSignOut={props.onSignOut} /> : <HubCard settings={settings} set={set} />)}
        {view === 'integrations' && !hosted && <HubOverride label="Use Hub-Configured Credentials" disabled={!Object.keys(hubAccounts).length} checked={settings.hubCredentials} onChange={(hubCredentials) => set({ hubCredentials })} />}
        {view === 'metadata' && <MetadataPage settings={settings} set={set} setSettings={setSettings} hubAccounts={hubAccounts} />}
        {view === 'aiProviders' && !hosted && (
          <>
            {settings.hubCredentials && hubAccounts.ai && <HubOverride label="Use My Own AI Server" checked={settings.ownAi} onChange={(ownAi) => set({ ownAi })} />}
            <AiCard own={settings.ai} fromHub={settings.hubCredentials && !settings.ownAi ? hubAccounts.ai : undefined} set={(patch) => setSettings((s) => ({ ...s, ai: { ...s.ai, ...patch } }))} />
            {onDevice && <OnDeviceCard own={settings.localAi} set={(patch) => setSettings((s) => ({ ...s, localAi: { ...s.localAi, ...patch } }))} />}
          </>
        )}
        {view === 'about' && <AboutPage service={props.service} />}
        {view === 'aiPrompts' && <AiPromptsPage settings={settings} set={set} />}
        {under.map((page) => <NavRow key={page} icon={PAGES[page].icon!} title={PAGES[page].title} onClick={() => onOpen(page)} />)}
        {view === 'aiProviders' && <SearchStores service={props.service} />}
      </main>
    </>
  );
}

const HubOverride = ({ label, checked, disabled, onChange }: { label: string; checked: boolean; disabled?: boolean; onChange: (on: boolean) => void }) => (
  <label className="check switch-label"><input type="checkbox" disabled={disabled} checked={!disabled && checked} onChange={(e) => onChange(e.target.checked)} />{label}</label>
);

/** In the order they are tried. */
const ART_PROVIDERS: Array<{ id: ArtProvider; name: string }> = [
  { id: 'romm', name: 'RomM' },
  { id: 'steamgriddb', name: 'SteamGridDB' },
  { id: 'retroachievements', name: 'RetroAchievements' },
  { id: 'libretro', name: 'libretro-thumbnails' },
  { id: 'sites', name: 'Guide sites' },
];

function MetadataPage({ settings, set, setSettings, hubAccounts }: { settings: Settings; set: (patch: Partial<Settings>) => void } & Pick<PageProps, 'setSettings' | 'hubAccounts'>) {
  const fromHub = settings.hubCredentials ? hubAccounts : {};
  const { artOff } = settings;
  return (
    <>
      {/* A browser cannot call RomM, RetroAchievements or SteamGridDB itself: the web app only has the hub's. */}
      {!hosted && <>
        <RommCard own={settings.romm} fromHub={fromHub.romm} set={(patch) => setSettings((s) => ({ ...s, romm: { ...s.romm, ...patch } }))} />
        <RaCard own={settings.ra} fromHub={fromHub.ra} set={(patch) => setSettings((s) => ({ ...s, ra: { ...s.ra, ...patch } }))} />
        <SgdbCard own={settings.sgdb} fromHub={fromHub.sgdb} set={(sgdb) => set({ sgdb })} />
      </>}
      <Card title="Artwork">
        {ART_PROVIDERS.map(({ id, name }) => <Toggle key={id} label={name} checked={!artOff.includes(id)} onChange={(on) => set({ artOff: on ? artOff.filter((other) => other !== id) : [...artOff, id] })} />)}
      </Card>
    </>
  );
}

function AppearancePage({ settings, set }: { settings: Settings; set: (patch: Partial<Settings>) => void }) {
  const seconds = (key: 'chromeHideSec' | 'dimSec', label: string, choices: Array<[number, string]>) => (
    <Field label={label}><Choice label={label} cols={choices.length} value={String(settings[key])} onChange={(v) => set({ [key]: Number(v) })} options={choices.map(([n, text]) => ({ id: String(n), label: text }))} /></Field>
  );
  return (
    <>
        <Card title="Appearance">
          <AppearanceFields settings={settings} set={set} materialYou={!hosted} />
        </Card>
        <Card title="Performance">
          <Toggle label="Low Performance Mode" checked={settings.lowPerf} onChange={(lowPerf) => set({ lowPerf })} />
          <Toggle label="Reduce motion" checked={settings.reduceMotion} onChange={(reduceMotion) => set({ reduceMotion })} />
        </Card>
        <Card title="Reader">
          <Field label="Background"><Choice label="Reader background" cols={3} value={settings.readerTheme} onChange={(readerTheme) => set({ readerTheme })} options={[...READER_BGS]} /></Field>
          <Field label="Text size">
            <div className="stepper">
              <button className="step" onClick={() => set({ fontSize: Math.max(FONT_MIN, settings.fontSize - 1) })} aria-label="Smaller text">A</button>
              <span className="value">{settings.fontSize}<small>px</small></span>
              <button className="step big" onClick={() => set({ fontSize: Math.min(FONT_MAX, settings.fontSize + 1) })} aria-label="Larger text">A</button>
            </div>
          </Field>
          <Field label="Scrollbar side"><Choice label="Scrollbar side" cols={2} value={settings.scrollbarSide} onChange={(scrollbarSide) => set({ scrollbarSide })} options={[{ id: 'left', label: 'Left' }, { id: 'right', label: 'Right' }]} /></Field>
          <Field label="Multi-page guides"><Choice label="Multi-page guides" cols={2} value={settings.pageMode} onChange={(pageMode) => set({ pageMode })} options={[{ id: 'contents', label: 'Pages' }, { id: 'scroll', label: 'Scroll' }]} /></Field>
        </Card>
        <Card title="Screen protection">
          {seconds('chromeHideSec', 'Hide controls after', [[0, 'Never'], [5, '5 s'], [10, '10 s'], [30, '30 s']])}
          {seconds('dimSec', 'Dim screen after', [[0, 'Never'], [30, '30 s'], [60, '1 min'], [120, '2 min'], [300, '5 min']])}
        </Card>
    </>
  );
}

const APP_ID = 'io.github.amn_96.wutdo';
const REPO = 'https://github.com/amn-96/wut-do';
const LIBRETRO_THUMBNAILS = 'https://github.com/libretro-thumbnails/libretro-thumbnails';
const POKEAPI = 'https://github.com/PokeAPI/pokeapi';
const BULBAPEDIA = 'https://bulbapedia.bulbagarden.net/wiki/Bulbapedia:Copyrights';
/** The license text is LICENSE.pdf inside the package listed here; Qualcomm hosts no copy on its own. */
const QNN_LICENSE = 'https://repo1.maven.org/maven2/com/qualcomm/qti/qnn-runtime/2.53.0/';
/** Obtainium's redirect page hands the app config to Obtainium, or offers to install it when it is missing. */
const OBTAINIUM = `https://apps.obtainium.imranr.dev/redirect?r=${encodeURIComponent(`obtainium://app/${encodeURIComponent(JSON.stringify({ id: APP_ID, url: REPO, author: 'amn-96', name: 'WutDo' }))}`)}`;

/** The GitHub mark (Octicons, MIT); Material Symbols has no brand icons. */
const GitHubMark = () => (
  <svg className="brand-mark" viewBox="0 0 16 16" aria-hidden="true"><path d="M8 0C3.58 0 0 3.58 0 8c0 3.54 2.29 6.53 5.47 7.59.4.07.55-.17.55-.38 0-.19-.01-.82-.01-1.49-2.01.37-2.53-.49-2.69-.94-.09-.23-.48-.94-.82-1.13-.28-.15-.68-.52-.01-.53.63-.01 1.08.58 1.23.82.72 1.21 1.87.87 2.33.66.07-.52.28-.87.51-1.07-1.78-.2-3.64-.89-3.64-3.95 0-.87.31-1.59.82-2.15-.08-.2-.36-1.02.08-2.12 0 0 .67-.21 2.2.82.64-.18 1.32-.27 2-.27s1.36.09 2 .27c1.53-1.04 2.2-.82 2.2-.82.44 1.1.16 1.92.08 2.12.51.56.82 1.27.82 2.15 0 3.07-1.87 3.75-3.65 3.95.29.25.54.73.54 1.48 0 1.07-.01 1.93-.01 2.2 0 .21.15.46.55.38A8.013 8.013 0 0 0 16 8c0-4.42-3.58-8-8-8z" /></svg>
);

const Fold = ({ name, children }: { name: string; children: ReactNode }) => (
  <details className="credit"><summary>{name}<Icon name="expand_more" /></summary>{children}</details>
);

function AboutPage({ service }: { service: ContentService }) {
  const [backupMsg, setBackupMsg] = useState('');
  const [changelog, setChangelog] = useState(false);
  const [dexLicense, setDexLicense] = useState(false);
  const picker = useRef<HTMLInputElement>(null);
  const backup = async (fn: () => Promise<string>) => { try { setBackupMsg(await fn()); } catch (e) { setBackupMsg(`Failed: ${(e as Error).message}`); } };
  const storage = useLibraryStorage(service, backupMsg);
  return (
    <>
        <Card title="Library">
          {storage && <StorageBreakdown {...storage} />}
          <div className="actions wide">
            <button className="tonal" onClick={() => backup(async () => { await exportBackup(service); return 'Exported.'; })}><Icon name="download" />Export</button>
            <button className="tonal" onClick={() => picker.current?.click()}><Icon name="upload" />Import</button>
          </div>
          <div className="actions wide">
            <button className="tonal" disabled={!storage?.use.embeddings} onClick={() => backup(async () => { await service.clearSearchData(); return 'Cleared search data.'; })}><Icon name="wutdo_ai_delete" />Clear RAG search data</button>
            <button className="text danger" onClick={() => { if (confirm('Delete all saved guides?')) backup(async () => { await service.clearLibrary(); return 'Deleted all guides.'; }); }}><Icon name="delete" />Delete all</button>
          </div>
          <input ref={picker} type="file" accept=".json,application/json" hidden onChange={(e) => { const file = e.target.files?.[0]; e.target.value = ''; if (file) backup(async () => `Imported ${await importBackup(service, file)} game(s).`); }} />
          {backupMsg && <p className="note" role="status">{backupMsg}</p>}
        </Card>
        <Card title={`WutDo ${appVersion.trim()}`}>
          <div className="actions wide">
            <button className="tonal" onClick={() => Browser.open({ url: REPO })}><GitHubMark />GitHub</button>
            <button className="tonal" onClick={() => setChangelog(true)}><Icon name="history" />Changelog</button>
            {Capacitor.isNativePlatform() && <button className="tonal" onClick={() => Browser.open({ url: OBTAINIUM })}><Icon name="add_to_home_screen" />Add to Obtainium</button>}
            <button className="tonal" onClick={() => exportLog(fetchLog)}><Icon name="receipt_long" />Export log</button>
          </div>
        </Card>
        <Card title="Attributions">
          <Fold name="libretro-thumbnails">
            <p className="note">Box art.</p>
            <div className="actions"><button className="tonal" onClick={() => Browser.open({ url: LIBRETRO_THUMBNAILS })} aria-label="libretro-thumbnails on GitHub"><GitHubMark />GitHub</button></div>
          </Fold>
          <Fold name="PokéAPI">
            <p className="note">Pokédex data from PokéAPI (BSD-3-Clause). Sprites from PokeAPI/sprites, images © Nintendo, Creatures Inc. and GAME FREAK Inc. Pokémon and Pokémon character names are trademarks of Nintendo. WutDo is not affiliated with Nintendo, Game Freak or The Pokémon Company.</p>
            <div className="actions">
              <button className="tonal" onClick={() => setDexLicense(true)} aria-label="PokéAPI license"><Icon name="description" />License</button>
              <button className="tonal" onClick={() => Browser.open({ url: POKEAPI })} aria-label="PokéAPI on GitHub"><GitHubMark />GitHub</button>
            </div>
          </Fold>
          <Fold name="Bulbapedia">
            <p className="note">Pokémon walkthroughs © Bulbapedia editors, CC BY-NC-SA 2.5. Pokémon Dollar sign by LiliCharlie and NeonMerlin, Wikimedia Commons, CC BY-SA 3.0.</p>
            <div className="actions"><button className="tonal" onClick={() => Browser.open({ url: BULBAPEDIA })} aria-label="Bulbapedia copyright and license"><Icon name="description" />License</button></div>
          </Fold>
          {Capacitor.isNativePlatform() && (
            <Fold name="Qualcomm AI Engine Direct">
              <p className="note">NPU runtime © Qualcomm Technologies, Inc., partly in the app and partly downloaded on request. Proprietary, under Qualcomm's own license.</p>
              <div className="actions"><button className="tonal" onClick={() => Browser.open({ url: QNN_LICENSE })} aria-label="Qualcomm AI Engine Direct license"><Icon name="description" />License</button></div>
            </Fold>
          )}
        </Card>
      {changelog && <Changelog onClose={() => setChangelog(false)} />}
      {dexLicense && (
        <Sheet title="PokéAPI license" onClose={() => setDexLicense(false)}>
          {pokeapiLicense.split('\n\n').map((paragraph) => <p key={paragraph} className="change">{paragraph}</p>)}
        </Sheet>
      )}
    </>
  );
}

const CHANGELOG_URL = 'https://raw.githubusercontent.com/amn-96/wut-do/main/CHANGELOG.md';

const changes = (markdown: string) => markdown.split('\n').filter(Boolean).map((line, i) => line.startsWith('### ') ? <h4 key={i} className="change-group">{line.slice(4)}</h4>
  : line.startsWith('## ') ? <h3 key={i} className="release">{line.slice(3)}</h3>
    : <p key={i} className="change">{line.replace(/^- /, '• ')}</p>);

/** The published changelog from its first release on. It only uses headings, one-line bullets and `<details>` blocks, so that is all this renders. */
function Changelog({ onClose }: { onClose: () => void }) {
  const [log, setLog] = useState('');
  const { err, guard, retry } = useGuard();
  useEffect(() => {
    void guard(async () => {
      const res = await fetch(CHANGELOG_URL);
      if (!res.ok) throw new Error(`Couldn't load the changelog (HTTP ${res.status}).`);
      const text = await res.text();
      setLog(text.slice(text.indexOf('\n## ')).replace(/\]\([^)]*\)/g, '').replace(/[`*[\]]/g, ''));
    });
  }, []);
  return (
    <Sheet title="Changelog" onClose={onClose}>
      <Notice err={err} onRetry={retry} />
      {log.split(/^<\/?details>$/m).map((part, i) => {
        const fold = part.match(/<summary>(.*)<\/summary>([\s\S]*)/);
        return fold ? <Fold key={i} name={fold[1]!}>{changes(fold[2]!)}</Fold> : <Fragment key={i}>{changes(part)}</Fragment>;
      })}
    </Sheet>
  );
}

const keyInput = (value: string, onChange: (v: string) => void, shown: boolean, toggle: () => void, disabled = false) => (
  <div className="input with-btn">
    <input type={shown ? 'text' : 'password'} value={value} disabled={disabled} onChange={(e) => onChange(e.target.value.trim())} autoCapitalize="off" autoCorrect="off" spellCheck={false} />
    <button className="icon-btn" disabled={disabled} onClick={toggle} aria-label={shown ? 'Hide key' : 'Show key'}><Icon name={shown ? 'visibility_off' : 'visibility'} /></button>
  </div>
);

const urlInput = (value: string, onChange: (v: string) => void, disabled = false) => (
  <input className="input" value={value} disabled={disabled} onChange={(e) => onChange(e.target.value)} onBlur={() => onChange(normalizeServerUrl(value))} inputMode="url" autoCapitalize="off" autoCorrect="off" spellCheck={false} />
);

function HubCard({ settings, set }: { settings: Settings; set: (patch: Partial<Settings>) => void }) {
  const [msg, setMsg] = useState('');
  const [showKey, setShowKey] = useState(false);
  const [code, setCode] = useState('');
  const [deviceName, setDeviceName] = useState(Capacitor.isNativePlatform() ? 'Android device' : 'Browser');
  const [warning, setWarning] = useState<'auto' | 'device'>();
  const pair = async () => {
    setMsg('Pairing...');
    try {
      const { key } = await pairWithHub(normalizeServerUrl(settings.serverUrl), code, deviceName);
      reconnectHub();
      set({ serverApiKey: key });
      setCode('');
      setMsg('Paired. This device now has its own key.');
    } catch (e) {
      setMsg((e as Error).message);
    }
  };
  const health = () => fetchHub(`${normalizeServerUrl(settings.serverUrl)}/api/v1/health`, { headers: { authorization: `Bearer ${settings.serverApiKey}` }, signal: AbortSignal.timeout(8_000) });
  useEffect(() => {
    if (!settings.serverUrl || !settings.serverApiKey) return;
    health().then((res) => (res.ok ? res.json() : undefined)).then((body) => { if (body?.device) setDeviceName(body.device); }, () => {});
  }, [settings.serverUrl, settings.serverApiKey]);
  const test = async () => {
    setMsg('Testing...');
    reconnectHub();
    try {
      const res = await health();
      setMsg({ 200: 'Connected.', 401: 'Server reached, but the API key was rejected.', 426: 'The hub requires https.', 429: 'Too many failed attempts from this network; wait 10 minutes.' }[res.status] ?? `Server answered ${res.status}.`);
    } catch {
      setMsg("Can't reach the server.");
    }
  };
  return (
    <Card title="Guide hub">
        <OfflineToggle settings={settings} set={set} />
        <Field label="Server URL">{urlInput(settings.serverUrl, (serverUrl) => set({ serverUrl }))}</Field>
        {/^http:/i.test(settings.serverUrl) && <p className="note" role="alert">The hub requires https.</p>}
        <Field label="API key">{keyInput(settings.serverApiKey, (serverApiKey) => set({ serverApiKey }), showKey, () => setShowKey(!showKey))}</Field>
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
          <Field label="Fetch mode"><Choice label="Fetch mode" cols={3} value={settings.fetchMode} onChange={(fetchMode) => (fetchMode !== 'server' && !settings.hideDeviceWarning ? setWarning(fetchMode) : set({ fetchMode }))} options={[{ id: 'auto', label: 'Auto', icon: 'auto_mode' }, { id: 'device', label: 'On device', icon: 'smartphone' }, { id: 'server', label: 'Server only', icon: 'dns' }]} /></Field>
        )}
        <div className="actions">
          <button className="filled" disabled={!settings.serverUrl || settings.offlineMode || (Capacitor.isNativePlatform() && settings.fetchMode === 'device')} onClick={test}><Icon name="network_check" />Test connection</button>
          {msg && <span className="note" role="status">{msg}</span>}
        </div>
        {Capacitor.isNativePlatform() && <details className="log"><summary>Fetch log</summary><pre className="note">{fetchLog.join('\n') || 'Nothing fetched yet.'}</pre></details>}
      {warning && <DeviceWarning onCancel={() => setWarning(undefined)} onAccept={(hide) => { set({ fetchMode: warning, hideDeviceWarning: hide }); setWarning(undefined); }} />}
    </Card>
  );
}

const OfflineToggle = ({ settings, set }: { settings: Settings; set: (patch: Partial<Settings>) => void }) => <Toggle label="Offline Mode" checked={settings.offlineMode} onChange={(offlineMode) => set({ offlineMode })} />;

function SignOutCard({ settings, set, onSignOut }: { settings: Settings; set: (patch: Partial<Settings>) => void; onSignOut: () => Promise<void> }) {
  const { err, guard } = useGuard();
  return (
    <Card title="Guide hub">
      <Notice err={err} />
      <OfflineToggle settings={settings} set={set} />
      <div className="actions"><button className="tonal" onClick={() => void guard(async () => { await api('/logout', { method: 'POST' }); await onSignOut(); })}><Icon name="logout" />Log out</button></div>
    </Card>
  );
}

/** The integration cards show the hub's account, locked, when `fromHub` is set; `own` is kept for when it is not. */
function RommCard({ own, fromHub, set }: { own: Settings['romm']; fromHub?: Settings['romm']; set: (patch: Partial<Settings['romm']>) => void }) {
  const { url, token } = fromHub ?? own;
  const [msg, setMsg] = useState('');
  const [showKey, setShowKey] = useState(false);
  const [pairing, setPairing] = useState(false);

  const test = async () => {
    setMsg('Testing...');
    try { setMsg(`Connected. ${(await rommClient(url, token).platforms()).length} platforms.`); } catch (e) { setMsg((e as Error).message); }
  };

  return (
    <Card title="RomM">
      <Field label="Server URL">{urlInput(url, (v) => set({ url: v }), !!fromHub)}</Field>
      <div className="actions">
        <button className="filled" disabled={!!fromHub || !url} onClick={() => setPairing(true)}><Icon name="link" />Pair</button>
      </div>
      <Field label="API key (Alt.)">{keyInput(token, (v) => set({ token: v }), showKey && !fromHub, () => setShowKey(!showKey), !!fromHub)}</Field>
      <div className="actions">
        <button className="tonal" disabled={!url || !token} onClick={test}><Icon name="network_check" />Test</button>
        {msg && <span className="note" role="status">{msg}</span>}
      </div>
      {pairing && <RommPairDialog url={url} onClose={() => setPairing(false)} onPaired={(newToken) => { set({ token: newToken }); setMsg('Paired.'); setPairing(false); }} />}
    </Card>
  );
}

function RommPairDialog({ url, onClose, onPaired }: { url: string; onClose: () => void; onPaired: (token: string) => void }) {
  const [code, setCode] = useState('');
  const [msg, setMsg] = useState('');
  const pair = async () => {
    setMsg('Pairing...');
    try { onPaired(await rommClient(url).exchangePairCode(code)); } catch (e) { setMsg((e as Error).message); }
  };
  return (
    <Sheet popup title="Pair with RomM" onClose={onClose}>
      <ol className="pair-steps">
        <li>In your RomM WebUI, navigate to Settings → Client API Tokens → Create. This app requires <code>roms.read</code>, <code>platforms.read</code>, and <code>collections.read</code>.</li>
        <li>Continue and press "Pair Device" to get a code to input below.</li>
      </ol>
      <Field label="Pairing code">
        <input className="input" value={code} onChange={(e) => setCode(e.target.value)} autoCapitalize="characters" autoCorrect="off" spellCheck={false} />
      </Field>
      {msg && <p className="note" role="status">{msg}</p>}
      <div className="menu-actions pair-actions">
        <button className="tonal on" disabled={!code.trim()} onClick={pair}><Icon name="link" />Pair</button>
      </div>
    </Sheet>
  );
}

function RaCard({ own, fromHub, set }: { own: Settings['ra']; fromHub?: Settings['ra']; set: (patch: Partial<Settings['ra']>) => void }) {
  const account = fromHub ?? own;
  const { username, apiKey } = account;
  const [msg, setMsg] = useState('');
  const [showKey, setShowKey] = useState(false);
  const test = async () => {
    setMsg('Testing...');
    try { await raClient(account).checkLogin(); setMsg('Connected.'); } catch (e) { setMsg((e as Error).message); }
  };
  return (
    <Card title="RetroAchievements">
      <Field label="Username"><input className="input" value={username} disabled={!!fromHub} onChange={(e) => set({ username: e.target.value.trim() })} autoCapitalize="off" autoCorrect="off" spellCheck={false} /></Field>
      <Field label="Web API key">{keyInput(apiKey, (v) => set({ apiKey: v }), showKey && !fromHub, () => setShowKey(!showKey), !!fromHub)}</Field>
      <div className="actions">
        <button className="filled" disabled={!username || !apiKey} onClick={test}><Icon name="network_check" />Test</button>
        {msg && <span className="note" role="status">{msg}</span>}
      </div>
    </Card>
  );
}

function SgdbCard({ own, fromHub, set }: { own: Settings['sgdb']; fromHub?: Settings['sgdb']; set: (sgdb: Settings['sgdb']) => void }) {
  const { apiKey } = fromHub ?? own;
  const [msg, setMsg] = useState('');
  const [showKey, setShowKey] = useState(false);
  const test = async () => {
    setMsg('Testing...');
    try { await steamGridDbClient(apiKey).checkKey(); setMsg('Connected.'); } catch (e) { setMsg((e as Error).message); }
  };
  return (
    <Card title="SteamGridDB">
      <Field label="API key">{keyInput(apiKey, (v) => set({ apiKey: v }), showKey && !fromHub, () => setShowKey(!showKey), !!fromHub)}</Field>
      <div className="actions">
        <button className="filled" disabled={!apiKey} onClick={test}><Icon name="network_check" />Test</button>
        {msg && <span className="note" role="status">{msg}</span>}
      </div>
    </Card>
  );
}

function AiCard({ own, fromHub, set }: { own: Settings['ai']; fromHub?: Settings['ai']; set: (patch: Partial<Settings['ai']>) => void }) {
  const ai = fromHub ?? own;
  const { baseUrl, apiKey, model, embeddingModel = '' } = ai;
  const hub = fromHub?.hub;
  const [msg, setMsg] = useState('');
  const [showKey, setShowKey] = useState(false);
  const [viaHub, setViaHub] = useState<boolean>(); // undefined until the hub has been checked
  useEffect(() => {
    setViaHub(undefined);
    if (!hub) return;
    let stale = false;
    void hubReached(hub).then((reached) => { if (!stale) setViaHub(reached); });
    return () => { stale = true; };
  }, [hub]);
  const test = async () => {
    setMsg('Testing...');
    try { await ask(ai, [{ role: 'user', content: 'Reply with the single word OK.' }], false); if (embeddingModel) await embedTexts(ai, ['OK']); setMsg('Connected.'); } catch (e) { setMsg((e as Error).message); }
    setViaHub(lastAiRequest?.viaHub);
  };
  return (
    <Card title="Local AI">
      <Field label="Server URL">{urlInput(baseUrl, (v) => set({ baseUrl: v }), !!fromHub)}</Field>
      <Field label="API key">{keyInput(apiKey, (v) => set({ apiKey: v }), showKey && !fromHub, () => setShowKey(!showKey), !!fromHub)}</Field>
      <Field label="Model name"><input className="input" value={model} disabled={!!fromHub} onChange={(e) => set({ model: e.target.value.trim() })} autoCapitalize="off" autoCorrect="off" spellCheck={false} /></Field>
      <Field label="Embedding model name (optional, for guide search)"><input className="input" value={embeddingModel} disabled={!!fromHub} onChange={(e) => set({ embeddingModel: e.target.value.trim() })} autoCapitalize="off" autoCorrect="off" spellCheck={false} /></Field>
      <p className="note">Any OpenAI-compatible server; the URL ends in /v1. The key can't be blank: use "noop" if your server doesn't check one.</p>
      <div className="actions">
        <button className="filled" disabled={!baseUrl || !apiKey || !model} onClick={test}>{(!hub || viaHub !== undefined) && <Icon name={hub && viaHub ? 'dns' : 'network_check'} />}Test</button>
        {msg && <span className="note" role="status">{msg}</span>}
      </div>
    </Card>
  );
}

function OnDeviceCard({ own, set }: { own: Settings['localAi']; set: (patch: Partial<Settings['localAi']>) => void }) {
  const download = useDownload();
  const [changed, setChanged] = useState(0);
  const device = useDeviceAi(`${download?.name} ${changed}`);
  const [confirmNpu, setConfirmNpu] = useState(false);
  const [msg, setMsg] = useState('');
  const [runs, setRuns] = useState<SpeedRun[]>([]);
  const [busy, setBusy] = useState(false);
  if (!device) return null;
  const npu = npuModelFor(device.soc);
  const has = (model: typeof GENERIC_MODEL) => device.files.some((file) => file.name === model.file);
  const backends = installedBackends(device);
  const ready = !missingEngine(device).length;
  const hasModels = installedModels(device).length > 0;
  const running = downloading();

  const work = async (job: () => Promise<void>) => { setBusy(true); try { await job(); } catch (e) { setMsg((e as Error).message); } setBusy(false); };
  const chooseBackend = (backend: Backend) => {
    setMsg('');
    if (backend !== 'npu') return set({ backend });
    setMsg('Testing the NPU...');
    void work(async () => {
      const score = await testNpu(npu!);
      const passed = score === CHECK_COUNT;
      if (passed) set({ backend });
      setMsg(`NPU test ${passed ? 'passed' : 'failed'}: ${score} of ${CHECK_COUNT} questions found their passage.`);
      setChanged((n) => n + 1);
    });
  };
  const progress = download && !download.error && (
    <>
      <ProgressMeter done={download.received} total={download.total} />
      <div className="actions"><button className="tonal" onClick={() => void cancelDownload()}><Icon name="close" />Cancel</button><span className="note">{fmt(download.received)} of {fmt(download.total)}</span></div>
    </>
  );
  const deleteRuntimes = !hasModels && !running && device.engine.length > 0 && (
    <div className="actions"><button className="tonal" disabled={busy} onClick={() => void work(async () => { await removeRuntimes(); setChanged((n) => n + 1); })}><Icon name="delete" />Delete AI runtimes ({fmt(device.engine.reduce((sum, { size }) => sum + size, 0))})</button></div>
  );
  const modelField = (title: string, model: typeof GENERIC_MODEL, onDownload: () => void) => (
    <Field label={`${title} · ${fmt(model.size)}`}>
      {download?.name === model.file && !download.error ? progress : has(model) ? (
        <div className="actions"><button className="tonal" disabled={busy || running} onClick={() => void work(async () => { await removeModel(model); setChanged((n) => n + 1); })}><Icon name="delete" />Delete</button></div>
      ) : (
        <div className="actions"><button className="filled" disabled={running} onClick={onDownload}><Icon name="download" />Download</button></div>
      )}
    </Field>
  );

  return (
    <Card title="On this device (experimental)">
      <Field label="Search model"><Choice label="Search model" cols={2} value={own.search} onChange={(search) => set({ search })} options={[{ id: 'server', label: 'Server', icon: 'dns' }, { id: 'device', label: 'This device', icon: 'smartphone' }]} /></Field>
      {!ready ? (
        <>
          <p className="note">RAG-powered guide search requires embeddings, which can be generated directly (and privately) on your device. Tap “set up” to download the necessary runtime libraries and embedding models. This feature will consume additional storage and may heat up your device when used.</p>
          {hasModels && <p className="note">Your downloaded models are kept.</p>}
          {download?.name === RUNTIMES && !download.error ? progress : (
            <div className="actions"><button className="filled" disabled={running} onClick={() => void downloadRuntimes()}><Icon name="download" />Set up</button></div>
          )}
          {npu && (
            <div className="actions"><span className="note">Includes Qualcomm’s QNN runtime; setting up accepts its license.</span><button className="text" onClick={() => Browser.open({ url: QNN_LICENSE })}>License</button></div>
          )}
          {download?.error && <p className="note" role="alert">{download.error}</p>}
          {deleteRuntimes}
        </>
      ) : <>
        <p className="row-meta">Chip: {device.soc}</p>
        {device.npuCrashed && <p className="note" role="alert">The NPU took the app down last time, so it is not used. Choose NPU below to try it again.</p>}
        {modelField('CPU/GPU model', GENERIC_MODEL, () => void downloadModels([GENERIC_MODEL]))}
        {npu && (
          <>
            {modelField('NPU model', npu, () => { set({ backend: 'npu' }); if (has(GENERIC_MODEL)) void downloadModels([npu]); else setConfirmNpu(true); })}
            {confirmNpu && <NpuDownloadDialog onCancel={() => setConfirmNpu(false)} onDownload={(skipFallback) => { setConfirmNpu(false); void downloadModels(skipFallback ? [npu] : [npu, GENERIC_MODEL]); }} />}
          </>
        )}
        {download?.error && <p className="note" role="alert">{download.error}</p>}
        {backends.length > 0 && (
          <>
            <Field label="Run on"><Choice label="Run on" cols={backends.length} value={activeBackend(own.backend, device) ?? own.backend} onChange={chooseBackend} options={backends.map(({ backend }) => ({ id: backend, label: backend.toUpperCase() }))} /></Field>
            {backends.some(({ backend }) => backend === 'npu') && <p className="note">The NPU has to pass a quick test before it is used for embedding. If it fails, the GPU is used.</p>}
            <div className="actions">
              <button className="tonal" disabled={busy} onClick={() => { setRuns([]); setMsg(''); void work(() => speedTest(device, (run) => setRuns((done) => [...done, run]))); }}><Icon name="speed" />Speed test</button>
              {busy && <span className="spinner" />}
            </div>
          </>
        )}
        {msg && <p className="note" role="status">{msg}</p>}
        {runs.map((run) => <p key={run.backend} className="note">{speedLine(run)}</p>)}
        {deleteRuntimes}
      </>}
    </Card>
  );
}

function NpuDownloadDialog({ onCancel, onDownload }: { onCancel: () => void; onDownload: (skipFallback: boolean) => void }) {
  const [skip, setSkip] = useState(false);
  return (
    <Sheet popup title="Download NPU model" onClose={onCancel}>
      {(close) => <>
        <p className="note">The NPU may not work on this device, so the CPU/GPU model ({fmt(GENERIC_MODEL.size)}) is downloaded too, as a fallback.</p>
        <label className="check switch-label"><input type="checkbox" checked={skip} onChange={(e) => setSkip(e.target.checked)} />Skip it, at my own risk</label>
        <div className="menu-actions">
          <button className="tonal" onClick={() => close()}>Cancel</button>
          <button className="tonal on" onClick={() => onDownload(skip)}>Download</button>
        </div>
      </>}
    </Sheet>
  );
}

const CONTEXT_SIZES: Array<[number, string]> = [[12000, '12k'], [24000, '24k'], [48000, '48k'], [96000, '96k']];

/** Debug page: edit the instruction summaries are asked against and see exactly what the last request carried. */
function AiPromptsPage({ settings, set }: { settings: Settings; set: (patch: Partial<Settings>) => void }) {
  return (
    <>
        <Card title="Summary">
          <Field label="Instruction (system message)">
            <textarea className="input prompt" value={settings.aiSummaryPrompt ?? DEFAULT_SUMMARY_PROMPT} onChange={(e) => set({ aiSummaryPrompt: e.target.value })} spellCheck={false} />
          </Field>
          <Field label="Most guide text sent (characters)"><Choice label="Most guide text sent" cols={CONTEXT_SIZES.length} value={String(settings.aiMaxChars)} onChange={(v) => set({ aiMaxChars: Number(v) })} options={CONTEXT_SIZES.map(([n, label]) => ({ id: String(n), label }))} /></Field>
          <div className="actions">
            <button className="tonal" disabled={settings.aiSummaryPrompt === null} onClick={() => set({ aiSummaryPrompt: null })}><Icon name="restart_alt" />Reset prompt</button>
          </div>
        </Card>
        <Card title="Last request">
          {lastAiRequest ? (
            <>
              <p className="row-meta">{lastAiRequest.at.toLocaleTimeString()} · {lastAiRequest.messages.reduce((n, m) => n + m.content.length, 0)} characters{lastAiRequest.trimmed ? ' · trimmed to fit' : ''}{lastAiRequest.ms !== undefined ? ` · ${(lastAiRequest.ms / 1000).toFixed(1)} s` : ' · no reply yet'}</p>
              <details className="log"><summary>Messages sent</summary><pre className="note">{lastAiRequest.messages.map((m) => `[${m.role}]\n${m.content}`).join('\n\n')}</pre></details>
            </>
          ) : <p className="note">Nothing sent yet.</p>}
        </Card>
    </>
  );
}

function DeviceWarning({ onCancel, onAccept }: { onCancel: () => void; onAccept: (hide: boolean) => void }) {
  const [hide, setHide] = useState(false);
  return (
    <Sheet popup title="On-device fetching" onClose={onCancel}>
      {(close) => <>
        <p className="device-warning"><Icon name="warning" /><span><b>Experimental.</b> Tested only on the Retroid Pocket Duo (Android 16, WebView 133) and may fail. A self-hosted hub is better supported.</span></p>
        <div className="menu-actions">
          <label className="check"><input type="checkbox" checked={hide} onChange={(e) => setHide(e.target.checked)} />Don't show again</label>
          <button className="tonal" onClick={() => close()}>Cancel</button>
          <button className="tonal on" onClick={() => onAccept(hide)}>Proceed</button>
        </div>
      </>}
    </Sheet>
  );
}
