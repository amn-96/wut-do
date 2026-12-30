import type { Bookmark, ViewDoc } from '@wutdo/core';
import { useRef } from 'react';
import { Icon } from './Icon';
import { DexTab, type DexView, numberAt } from './Pokedex';
import { brightnessSupported } from './brightness';
import type { PageMode } from './PagedReader';
import type { ContentsEntry } from './Sheet';
import type { Position } from './position';
import { ScrubBar } from './ScrubBar';
import { FONT_MAX, FONT_MIN, MARGIN_MAX, MARGIN_STEP, type Settings } from './settings';
import { Choice, Field, READER_BGS, Select, Switch } from './ui';

/** A saved summary or answer, as listed in the panel. */
export interface AiEntry { id: string; icon: string; title: string; text: string; createdAt: number; disabled: boolean; onOpen: () => void; onRemove: () => void }

/** What the reader owns: settings it can change and the bookmarks of the open guide. */
export interface PanelProps {
  kind: ViewDoc['kind'];
  settings: Settings;
  set: (patch: Partial<Settings>) => void;
  bookmarks: Bookmark[];
  onAddBookmark: () => void;
  onRemoveBookmark: (id: string) => void;
  onJump: (pos: Position) => void;
  /** Newest first; absent for guides that have no text for a model to read. */
  ai?: AiEntry[];
  /** Set for the guides of a Pokémon game. */
  dex?: DexView;
}

/** What only the inner reader knows: its contents list (shown from the bottom bar), the rewrap toggle (text) and page mode (multi-page). */
export interface PanelExtras {
  contents?: { entries: ContentsEntry[]; current: number; onPick: (i: number) => void };
  rewrap?: { on: boolean; toggle: () => void };
  pageMode?: { value: PageMode; set: (m: PageMode) => void };
}

const TABS = [{ id: 'display', label: 'Display', icon: 'tune' }, { id: 'bookmarks', label: 'Bookmarks', icon: 'bookmarks' }, { id: 'ai', label: 'AI Content', icon: 'smart_toy' }, { id: 'dex', label: 'Pokédex', icon: 'pokedex' }] as const;
export type PanelTab = (typeof TABS)[number]['id'];

/**
 * Side options panel: display options and bookmarks. Mounted on the right edge, by its button, and overlays the text
 * (ReaderBar decides when it is `shown`).
 */
export function ReaderPanel({ panel, rewrap, pageMode, shown, tab, onTab, onClose }: PanelExtras & { panel: PanelProps; shown: boolean; tab: PanelTab; onTab: (tab: PanelTab) => void; onClose: () => void }) {
  const { kind, settings, set, bookmarks } = panel;
  const tabs = TABS.filter((t) => (t.id !== 'bookmarks' || kind !== 'image') && (t.id !== 'ai' || panel.ai) && (t.id !== 'dex' || panel.dex));
  const active = tabs.some((t) => t.id === tab) ? tab : 'display';
  const body = useRef<HTMLDivElement>(null);
  const font = (size: number) => set({ fontSize: Math.min(FONT_MAX, Math.max(FONT_MIN, size)) });

  return (
    <>
    <div className={`panel-scrim${shown ? ' shown' : ''}`} onClick={onClose} />
    <aside className={`panel glass${shown ? ' shown' : ''}`} inert={!shown} aria-label="Reader options">
      <header className="tabs" role="tablist">
        {tabs.map((t) => (
          <button key={t.id} role="tab" aria-selected={t.id === active} className={t.id === active ? 'on' : ''} onClick={() => onTab(t.id)}>
            <Icon name={t.icon} /><span>{t.id === 'bookmarks' && bookmarks.length > 0 ? `${t.label} ${bookmarks.length}` : t.id === 'ai' && panel.ai!.length > 0 ? `${t.label} ${panel.ai!.length}` : t.label}</span>
          </button>
        ))}
      </header>
      <div ref={body} className={`panel-body${active === 'dex' ? ` scrubbed ${settings.scrollbarSide}` : ''}`}>
        {active === 'display' && (
          <>
            {brightnessSupported && (
              <Field label="Brightness">
                <div className="slider-row">
                  <div className="bright">
                    <input type="range" min={0.02} max={1} step={0.01} value={settings.brightness ?? 1} onChange={(e) => set({ brightness: Number(e.target.value) })} aria-label="Brightness" />
                    <Icon name="brightness_low" />
                  </div>
                  <button className={`chip-btn${settings.brightness === null ? ' on' : ''}`} aria-pressed={settings.brightness === null} onClick={() => set({ brightness: null })}>{settings.brightness === null ? 'System' : `${Math.round(settings.brightness * 100)}%`}</button>
                </div>
              </Field>
            )}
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
        {active === 'dex' && panel.dex && <DexTab {...panel.dex} />}
        {active === 'ai' && panel.ai && (
          panel.ai.length === 0 ? <p className="note">Nothing here yet. Tap the sparkle in the top bar: Search answers a question about this guide, Help summarizes where you are.</p> : (
            <ul className="summaries">{panel.ai.map((entry) => (
              <li key={entry.id} className="summary-card">
                <button className="open" disabled={entry.disabled} onClick={() => { entry.onOpen(); onClose(); }}>
                  <b><Icon name={entry.icon} />{entry.title}</b>
                  <span>{entry.text}</span>
                  <small>{new Date(entry.createdAt).toLocaleString([], { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })}</small>
                </button>
                <button className="icon-btn" onClick={() => { if (confirm(`Delete "${entry.title}"?`)) entry.onRemove(); }} aria-label={`Delete ${entry.title}`}><Icon name="close" /></button>
              </li>
            ))}</ul>
          )
        )}
      </div>
      {active === 'dex' && <ScrubBar side={settings.scrollbarSide} hidden={false} scrollOnRelease={settings.lowPerf} target={body} labelAt={numberAt} />}
    </aside>
    </>
  );
}
