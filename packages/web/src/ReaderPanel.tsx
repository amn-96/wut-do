import { type Bookmark, type SavedSummary, type ViewDoc, parseSummary } from '@wutdo/core';
import { useState } from 'react';
import { Icon } from './Icon';
import type { PageMode } from './PagedReader';
import type { ContentsEntry } from './Sheet';
import type { Position } from './position';
import { FONT_MAX, FONT_MIN, MARGIN_MAX, MARGIN_STEP, type Settings } from './settings';
import { Choice, Field, READER_BGS, Select, Switch } from './ui';

/** What the reader owns: settings it can change and the bookmarks of the open guide. */
export interface PanelProps {
  kind: ViewDoc['kind'];
  settings: Settings;
  set: (patch: Partial<Settings>) => void;
  bookmarks: Bookmark[];
  onAddBookmark: () => void;
  onRemoveBookmark: (id: string) => void;
  onJump: (pos: Position) => void;
  /** Saved AI summaries; absent for guides that have no text to summarize. */
  summaries?: { saved: SavedSummary[]; onOpen: (s: SavedSummary) => void; onRemove: (id: string) => void };
}

/** What only the inner reader knows: its contents list (shown from the bottom bar), the rewrap toggle (text) and page mode (multi-page). */
export interface PanelExtras {
  contents?: { entries: ContentsEntry[]; current: number; onPick: (i: number) => void };
  rewrap?: { on: boolean; toggle: () => void };
  pageMode?: { value: PageMode; set: (m: PageMode) => void };
}

const TABS = [{ id: 'display', label: 'Display', icon: 'tune' }, { id: 'bookmarks', label: 'Bookmarks', icon: 'bookmarks' }, { id: 'summaries', label: 'Summaries', icon: 'wutdo_signpost' }] as const;

/**
 * Side options panel: display options and bookmarks. Mounted on the right edge, by its button, and overlays the text
 * (ReaderBar decides when it is `shown`).
 */
export function ReaderPanel({ panel, rewrap, pageMode, shown, onClose }: PanelExtras & { panel: PanelProps; shown: boolean; onClose: () => void }) {
  const { kind, settings, set, bookmarks } = panel;
  const [tab, setTab] = useState<(typeof TABS)[number]['id']>('display');
  const tabs = TABS.filter((t) => (t.id !== 'bookmarks' || kind !== 'image') && (t.id !== 'summaries' || panel.summaries));
  const active = tabs.some((t) => t.id === tab) ? tab : 'display';
  const font = (size: number) => set({ fontSize: Math.min(FONT_MAX, Math.max(FONT_MIN, size)) });

  return (
    <>
    <div className={`panel-scrim${shown ? ' shown' : ''}`} onClick={onClose} />
    <aside className={`panel glass${shown ? ' shown' : ''}`} inert={!shown} aria-label="Reader options">
      <header className="tabs" role="tablist">
        {tabs.map((t) => (
          <button key={t.id} role="tab" aria-selected={t.id === active} className={t.id === active ? 'on' : ''} onClick={() => setTab(t.id)}>
            <Icon name={t.icon} /><span>{t.id === 'bookmarks' && bookmarks.length > 0 ? `${t.label} ${bookmarks.length}` : t.id === 'summaries' && panel.summaries!.saved.length > 0 ? `${t.label} ${panel.summaries!.saved.length}` : t.label}</span>
          </button>
        ))}
      </header>
      <div className="panel-body">
        {active === 'display' && (
          <>
            <Field label="Brightness">
              <div className="slider-row">
                <div className="bright">
                  <input type="range" min={0.02} max={1} step={0.01} value={settings.brightness ?? 1} onChange={(e) => set({ brightness: Number(e.target.value) })} aria-label="Brightness" />
                  <Icon name="brightness_low" />
                </div>
                <button className={`chip-btn${settings.brightness === null ? ' on' : ''}`} aria-pressed={settings.brightness === null} onClick={() => set({ brightness: null })}>{settings.brightness === null ? 'System' : `${Math.round(settings.brightness * 100)}%`}</button>
              </div>
            </Field>
            <Field label="Background"><Select label="Background" value={settings.readerTheme} onChange={(readerTheme) => set({ readerTheme })} options={[...READER_BGS]} /></Field>
            {kind !== 'image' && (
              <div className="pair">
                <Field label="Text size">
                  <div className="stepper">
                    <button className="step" onClick={() => font(settings.fontSize - 1)} disabled={settings.fontSize <= FONT_MIN} aria-label="Smaller text">A</button>
                    <span className="value">{settings.fontSize}<small>px</small></span>
                    <button className="step big" onClick={() => font(settings.fontSize + 1)} disabled={settings.fontSize >= FONT_MAX} aria-label="Larger text">A</button>
                  </div>
                </Field>
                {rewrap && <Field label="Rewrap"><div className="switch-cell"><Switch label="Rewrap text" checked={rewrap.on} onChange={rewrap.toggle} /></div></Field>}
              </div>
            )}
            {kind !== 'image' && (
              <Field label="Margins">
                <div className="stepper">
                  <button className="step" onClick={() => set({ readerMargin: Math.max(0, settings.readerMargin - MARGIN_STEP) })} disabled={settings.readerMargin <= 0} aria-label="Narrower margins">−</button>
                  <span className="value"><Icon name="wutdo_margins" />{settings.readerMargin}<small>px</small></span>
                  <button className="step" onClick={() => set({ readerMargin: Math.min(MARGIN_MAX, settings.readerMargin + MARGIN_STEP) })} disabled={settings.readerMargin >= MARGIN_MAX} aria-label="Wider margins">+</button>
                </div>
              </Field>
            )}
            {pageMode && <Field label="Page mode"><Choice label="Page mode" cols={2} value={pageMode.value} onChange={pageMode.set} options={[{ id: 'contents', label: 'Pages' }, { id: 'scroll', label: 'Scroll' }]} /></Field>}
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
        {active === 'summaries' && panel.summaries && (
          panel.summaries.saved.length === 0 ? <p className="note">No summaries yet. Tap the sparkle in the top bar to summarize where you are.</p> : (
            <ul className="summaries">{panel.summaries.saved.map((s) => (
              <li key={s.id} className="summary-card">
                <button className="open" onClick={() => { panel.summaries!.onOpen(s); onClose(); }}>
                  <b>{s.title}</b>
                  <span>{parseSummary(s.reply)?.summary ?? s.reply}</span>
                  <small>{new Date(s.createdAt).toLocaleString([], { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })}</small>
                </button>
                <button className="icon-btn" onClick={() => { if (confirm(`Delete the summary of ${s.title}?`)) panel.summaries!.onRemove(s.id); }} aria-label={`Delete summary of ${s.title}`}><Icon name="close" /></button>
              </li>
            ))}</ul>
          )
        )}
      </div>
    </aside>
    </>
  );
}
