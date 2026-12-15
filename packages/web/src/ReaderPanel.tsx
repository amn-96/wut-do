import type { Bookmark, ViewDoc } from '@guide-shelf/core';
import { type ReactNode, useState } from 'react';
import { Icon } from './Icon';
import { type ContentsEntry, ContentsList } from './Sheet';
import type { Position } from './position';
import { FONT_MAX, FONT_MIN, type Settings } from './settings';
import { Segmented } from './ui';

/** What the reader owns: settings it can change and the bookmarks of the open guide. */
export interface PanelProps {
  kind: ViewDoc['kind'];
  settings: Settings;
  set: (patch: Partial<Settings>) => void;
  bookmarks: Bookmark[];
  onAddBookmark: () => void;
  onRemoveBookmark: (id: string) => void;
  onJump: (pos: Position) => void;
}

/** What only the inner reader knows: its contents list and (text guides) the rewrap toggle. */
export interface PanelExtras {
  contents?: { entries: ContentsEntry[]; current: number; onPick: (i: number) => void; extra?: ReactNode };
  rewrap?: { on: boolean; toggle: () => void };
}

const TABS = [{ id: 'display', label: 'Display', icon: 'tune' }, { id: 'contents', label: 'Contents', icon: 'list' }, { id: 'bookmarks', label: 'Bookmarks', icon: 'bookmark' }] as const;

/**
 * Side options panel: display options, contents, bookmarks. Mounted on the left or right edge, pinned open or shown on demand
 * (ReaderBar decides when it is `shown`).
 */
export function ReaderPanel({ panel, contents, rewrap, shown, onClose, onUse }: PanelExtras & { panel: PanelProps; shown: boolean; onClose: () => void; onUse: () => void }) {
  const { kind, settings, set, bookmarks } = panel;
  const [tab, setTab] = useState<(typeof TABS)[number]['id']>('display');
  const tabs = TABS.filter((t) => (t.id === 'contents' ? !!contents?.entries.length : t.id === 'bookmarks' ? kind !== 'image' : true));
  const active = tabs.some((t) => t.id === tab) ? tab : 'display';
  const font = (size: number) => set({ fontSize: Math.min(FONT_MAX, Math.max(FONT_MIN, size)) });
  const dismiss = () => { if (!settings.panelPinned) onClose(); };

  return (
    <aside className={`panel ${settings.panelSide}${settings.panelPinned ? ' pinned drift' : ''}${shown ? ' shown' : ''}`} inert={!shown} aria-label="Reader options" onPointerDownCapture={onUse} onInputCapture={onUse}>
      <header>
        <div className="tabs" role="tablist">
          {tabs.map((t) => (
            <button key={t.id} role="tab" aria-label={t.label} aria-selected={t.id === active} className={t.id === active ? 'on' : ''} onClick={() => setTab(t.id)}>
              <Icon name={t.icon} /><span>{t.id === 'bookmarks' && bookmarks.length > 0 ? `${t.label} ${bookmarks.length}` : t.label}</span>
            </button>
          ))}
        </div>
        <button className={`icon-btn${settings.panelPinned ? ' on' : ''}`} aria-pressed={settings.panelPinned} aria-label="Pin panel" title="Keep this panel open" onClick={() => set({ panelPinned: !settings.panelPinned })}><Icon name="push_pin" /></button>
        {!settings.panelPinned && <button className="icon-btn" aria-label="Close panel" onClick={onClose}><Icon name="close" /></button>}
      </header>
      <div className="panel-body">
        {active === 'display' && (
          <>
            {kind !== 'image' && (
              <div className="opt">
                <label>Text size <small>{settings.fontSize}px</small></label>
                <div className="size-row">
                  <button className="icon-btn" onClick={() => font(settings.fontSize - 1)} disabled={settings.fontSize <= FONT_MIN} aria-label="Smaller text"><Icon name="text_decrease" /></button>
                  <input type="range" min={FONT_MIN} max={FONT_MAX} value={settings.fontSize} onChange={(e) => font(Number(e.target.value))} aria-label="Text size" />
                  <button className="icon-btn" onClick={() => font(settings.fontSize + 1)} disabled={settings.fontSize >= FONT_MAX} aria-label="Larger text"><Icon name="text_increase" /></button>
                </div>
              </div>
            )}
            {rewrap && (
              <div className="opt row-opt">
                <label title="Join hard-wrapped lines into paragraphs. Can misjudge tables; off shows the guide exactly as written.">Rewrap text</label>
                <input type="checkbox" role="switch" className="switch" checked={rewrap.on} onChange={rewrap.toggle} aria-label="Rewrap text" />
              </div>
            )}
            <div className="opt">
              <label>Background</label>
              <Segmented label="Background" value={settings.readerTheme} onChange={(readerTheme) => set({ readerTheme })} options={[{ id: 'paper', label: 'Paper' }, { id: 'grey', label: 'Grey' }, { id: 'oled', label: 'OLED Black' }]} />
            </div>
            <div className="opt">
              <label>Brightness <small>{settings.brightness === null ? 'system' : `${Math.round(settings.brightness * 100)}%`}</small></label>
              <div className="size-row">
                <Icon name="brightness_low" />
                <input type="range" min={0.02} max={1} step={0.01} value={settings.brightness ?? 1} onChange={(e) => set({ brightness: Number(e.target.value) })} aria-label="Brightness" />
                <Icon name="brightness_high" />
                <button className={`text${settings.brightness === null ? ' on' : ''}`} aria-pressed={settings.brightness === null} onClick={() => set({ brightness: null })}>System</button>
              </div>
            </div>
          </>
        )}
        {active === 'contents' && contents && (
          <>
            {contents.extra}
            <ContentsList entries={contents.entries} current={contents.current} onPick={(i) => { contents.onPick(i); dismiss(); }} />
          </>
        )}
        {active === 'bookmarks' && (
          <>
            <button className="tonal" onClick={panel.onAddBookmark}><Icon name="add" />Bookmark here</button>
            {bookmarks.length === 0 ? <p className="note">No bookmarks yet.</p> : (
              <ul className="contents">{bookmarks.map((b) => (
                <li key={b.id} className="bm">
                  <button className="row" onClick={() => { panel.onJump(b.pos); dismiss(); }}>{b.label}</button>
                  <button className="icon-btn" onClick={() => panel.onRemoveBookmark(b.id)} aria-label={`Remove bookmark ${b.label}`}><Icon name="delete" /></button>
                </li>
              ))}</ul>
            )}
          </>
        )}
      </div>
    </aside>
  );
}
