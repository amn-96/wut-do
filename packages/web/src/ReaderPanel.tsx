import type { Bookmark, ViewDoc } from '@guide-shelf/core';
import { type ReactNode, useState } from 'react';
import { Icon } from './Icon';
import { type ContentsEntry, ContentsList } from './Sheet';
import type { Position } from './position';
import { FONT_MAX, FONT_MIN, type Settings } from './settings';
import { Choice, Field, READER_BGS, Toggle } from './ui';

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

const TABS = [{ id: 'display', label: 'Display', icon: 'tune' }, { id: 'contents', label: 'Contents', icon: 'toc' }, { id: 'bookmarks', label: 'Bookmarks', icon: 'bookmarks' }] as const;

/**
 * Side options panel: display options, contents, bookmarks. Mounted on the left or right edge and overlays the text
 * (ReaderBar decides when it is `shown`).
 */
export function ReaderPanel({ panel, contents, rewrap, shown, onClose }: PanelExtras & { panel: PanelProps; shown: boolean; onClose: () => void }) {
  const { kind, settings, set, bookmarks } = panel;
  const [tab, setTab] = useState<(typeof TABS)[number]['id']>('display');
  const tabs = TABS.filter((t) => (t.id === 'contents' ? !!contents?.entries.length : t.id === 'bookmarks' ? kind !== 'image' : true));
  const active = tabs.some((t) => t.id === tab) ? tab : 'display';
  const font = (size: number) => set({ fontSize: Math.min(FONT_MAX, Math.max(FONT_MIN, size)) });

  return (
    <>
    <div className={`panel-scrim${shown ? ' shown' : ''}`} onClick={onClose} />
    <aside className={`panel glass ${settings.panelSide}${shown ? ' shown' : ''}`} inert={!shown} aria-label="Reader options">
      <header className="tabs" role="tablist">
        {tabs.map((t) => (
          <button key={t.id} role="tab" aria-selected={t.id === active} className={t.id === active ? 'on' : ''} onClick={() => setTab(t.id)}>
            <Icon name={t.icon} /><span>{t.id === 'bookmarks' && bookmarks.length > 0 ? `${t.label} ${bookmarks.length}` : t.label}</span>
          </button>
        ))}
      </header>
      <div className="panel-body">
        {active === 'display' && (
          <>
            <Field label="Background"><Choice label="Background" value={settings.readerTheme} onChange={(readerTheme) => set({ readerTheme })} options={[...READER_BGS]} /></Field>
            {kind !== 'image' && (
              <Field label="Text size">
                <div className="stepper">
                  <button className="step" onClick={() => font(settings.fontSize - 1)} disabled={settings.fontSize <= FONT_MIN} aria-label="Smaller text">A</button>
                  <span className="value">{settings.fontSize}<small>px</small></span>
                  <button className="step big" onClick={() => font(settings.fontSize + 1)} disabled={settings.fontSize >= FONT_MAX} aria-label="Larger text">A</button>
                </div>
              </Field>
            )}
            <Field label="Brightness">
              <div className="slider-row">
                <Icon name="brightness_low" />
                <input type="range" min={0.02} max={1} step={0.01} value={settings.brightness ?? 1} onChange={(e) => set({ brightness: Number(e.target.value) })} aria-label="Brightness" />
                <button className={`chip-btn${settings.brightness === null ? ' on' : ''}`} aria-pressed={settings.brightness === null} onClick={() => set({ brightness: null })}>{settings.brightness === null ? 'System' : `${Math.round(settings.brightness * 100)}%`}</button>
              </div>
            </Field>
            {rewrap && <Toggle label="Rewrap text" checked={rewrap.on} onChange={rewrap.toggle} />}
          </>
        )}
        {active === 'contents' && contents && (
          <>
            {contents.extra}
            <ContentsList entries={contents.entries} current={contents.current} onPick={(i) => { contents.onPick(i); onClose(); }} />
          </>
        )}
        {active === 'bookmarks' && (
          <>
            <button className="tonal" onClick={panel.onAddBookmark}><Icon name="add" />Bookmark here</button>
            {bookmarks.length === 0 ? <p className="note">No bookmarks yet.</p> : (
              <ul className="contents">{bookmarks.map((b) => (
                <li key={b.id} className="bm">
                  <button className="row" onClick={() => { panel.onJump(b.pos); onClose(); }}>{b.label}</button>
                  <button className="icon-btn" onClick={() => panel.onRemoveBookmark(b.id)} aria-label={`Remove bookmark ${b.label}`}><Icon name="delete" /></button>
                </li>
              ))}</ul>
            )}
          </>
        )}
      </div>
    </aside>
    </>
  );
}
