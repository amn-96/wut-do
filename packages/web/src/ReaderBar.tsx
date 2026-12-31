import type { SectionScope } from '@wutdo/core';
import { type MouseEvent as TapEvent, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { useIdle } from './burnin';
import { FindBar } from './FindBar';
import { Icon } from './Icon';
import { type PanelExtras, type PanelProps, type PanelTab, ReaderPanel } from './ReaderPanel';
import { ContentsList, Sheet } from './Sheet';
import { type Chapters, ScrubBar, useMaxScroll } from './ScrubBar';
import { motionOff } from './transition';
import type { Settings } from './settings';
import { onBack as onBackButton } from './back';
import { type MenuAction, MenuButton } from './ui';
import { FoldButton } from './OverlayUi';

/** `scope` confines the first match shown to a section of the guide (see `SectionScope`); without it the first match is the first in the guide. */
export interface FindProps { total: number; index: number; onQuery: (q: string, scope?: SectionScope) => void; onStep: (delta: 1 | -1) => void }

/** Prev and next page (absent at either end) for guides read one page at a time; they flank the bottom bar's contents button. */
export interface Pager { prev?: () => void; next?: () => void }

/** What every reader shares: the title, how to leave, bar behavior, and what the options panel needs. */
/**
 * `ai` is absent when no AI endpoint is set up or the guide has no text. `findReq` opens find with that text, landing in `scope` (a new `n`
 * asks again). `floating` is the minimized summary or search: its button shows while `shown`.
 */
export interface Chrome {
  title: string; onBack: () => void; mode: Settings['readerBar']; panel: PanelProps; ai?: MenuAction[];
  findReq?: { q: string; n: number; scope?: SectionScope };
  /** Takes a tapped guide link; true when it was handled. */
  onLink?: (href: string) => boolean;
  /** A new value opens the panel on the Pokédex. */
  dexReq?: number;
  floating?: { icon: string; label: string; shown: boolean; working: boolean; onOpen: () => void };
}

/** A tap on the reading area toggles the bar. Frames report their own taps, since those never reach the document. */
export const TAP_EVENT = 'reader-tap';

/**
 * The reader's chrome for text, paged and HTML guides: the header bar, the side options panel and the progress hairline, which stays at the top of the screen. All of it
 * overlays the content (never pushes it). The header slides away while scrolling down
 * and returns on scroll up or a tap, like a media player; an open panel locks the page scroll. After `chromeHideSec` without input everything
 * hides, so no bright element stays lit on an OLED screen.
 */
/** A light squash and spring-back so a tap on the bottom bar visibly lands. */
const bounce = (e: TapEvent<HTMLElement>) => {
  if (motionOff() || !(e.target as Element).closest('button:not(:disabled)')) return;
  e.currentTarget.animate([{ scale: 1 }, { scale: 0.96, offset: 0.35 }, { scale: 1 }], { duration: 260, easing: 'cubic-bezier(.3, 1.4, .5, 1)' });
};

/** Upright phones and handhelds, where the bar's buttons would squeeze out the title. */
const narrowScreen = matchMedia('(max-width: 560px)');
const onNarrowChange = (notify: () => void) => { narrowScreen.addEventListener('change', notify); return () => narrowScreen.removeEventListener('change', notify); };

export function ReaderBar({ chrome, find, extras, chapters, pager }: { chrome: Chrome; find?: FindProps; extras?: PanelExtras; chapters?: Chapters; pager?: Pager }) {
  const { mode, onBack, panel } = chrome;
  const { chromeHideSec } = panel.settings;
  const [visible, setVisible] = useState(mode !== 'hide');
  const [finding, setFinding] = useState(false);
  const [panelOpen, setPanelOpen] = useState(false);
  const [panelTab, setPanelTab] = useState<PanelTab>('display');
  const [drawerOpen, setDrawerOpen] = useState(false);
  const progress = useRef<HTMLDivElement>(null);
  const percent = useRef<HTMLSpanElement>(null);
  const wokeAt = useRef(0);
  const narrow = useSyncExternalStore(onNarrowChange, () => narrowScreen.matches);
  const idle = useIdle(chromeHideSec, () => { wokeAt.current = Date.now(); });
  const closeFind = () => { setFinding(false); find?.onQuery(''); };
  const findReq = chrome.findReq;
  useEffect(() => { if (findReq && find) { setFinding(true); setVisible(true); } }, [findReq]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (chrome.dexReq) { setPanelTab('dex'); setPanelOpen(true); } }, [chrome.dexReq]);
  const closePanel = () => setPanelOpen(false);
  const contents = extras?.contents;
  const section = contents?.entries[contents.current]?.label;
  const paged = !!pager;
  const footer = paged || !!contents?.entries.length;

  const paintProgress = () => {
    const frac = maxScroll.current > 0 ? Math.min(1, window.scrollY / maxScroll.current) : 0;
    progress.current?.style.setProperty('transform', `scaleX(${frac})`);
    const text = `${Math.round(frac * 100)}%`;
    // Each write re-lays out the bar.
    if (percent.current && percent.current.textContent !== text) percent.current.textContent = text;
  };
  // The guide's height settles after the saved place is restored, with no scroll event to follow.
  const maxScroll = useMaxScroll(paintProgress);
  // Restoring the saved position scrolls too, so only scrolls that follow the reader's own input hide the bar.
  const userActed = useRef(false);
  useEffect(() => {
    const on = () => { userActed.current = true; };
    const inputs = ['touchstart', 'wheel', 'keydown'] as const;
    inputs.forEach((e) => window.addEventListener(e, on, { passive: true }));
    return () => inputs.forEach((e) => window.removeEventListener(e, on));
  }, []);

  useEffect(() => {
    let last = window.scrollY;
    let frame = 0;
    // Scroll fires several times a frame; once per frame is enough.
    const update = () => {
      frame = 0;
      const y = window.scrollY;
      const max = maxScroll.current;
      paintProgress();
      if (mode !== 'auto' || Math.abs(y - last) < 6) return;
      if (!userActed.current) { last = y; return; }
      setVisible(finding || y < last || y < 44 || (paged && y >= max - 44)); // next is wanted at the end of a page
      last = y;
    };
    const onScroll = () => { frame ||= requestAnimationFrame(update); };
    paintProgress(); // closing find brings back an empty percent
    const onTap = () => {
      if (Date.now() - wokeAt.current < 500) return;
      if (mode !== 'always') setVisible((v) => !v);
    };
    const onClick = (e: MouseEvent) => { if (!(e.target as Element).closest('a, button, input, select, summary, header, aside, nav, img, .scrim, .menu-scrim, .scrub, .lightbox, .panel-scrim')) onTap(); };
    const onFrameTap = () => onTap();
    window.addEventListener('scroll', onScroll, { passive: true });
    document.addEventListener('click', onClick);
    window.addEventListener(TAP_EVENT, onFrameTap);
    return () => { cancelAnimationFrame(frame); window.removeEventListener('scroll', onScroll); document.removeEventListener('click', onClick); window.removeEventListener(TAP_EVENT, onFrameTap); };
  }, [mode, finding, paged, narrow]);

  useEffect(() => { if (idle) { setPanelOpen(false); setDrawerOpen(false); } }, [idle]);

  const latest = useRef({ finding, panelOpen, onBack, closeFind });
  latest.current = { finding, panelOpen, onBack, closeFind };
  useEffect(() => {
    return onBackButton(() => {
      if (document.querySelector('.scrim, .lightbox')) return;
      if (latest.current.finding) latest.current.closeFind();
      else if (latest.current.panelOpen) closePanel();
      else latest.current.onBack();
    });
  }, []);

  const aiActions: MenuAction[] = chrome.ai ? [...chrome.ai, { icon: 'smart_toy', label: 'AI Content', onPick: () => { setPanelTab('ai'); setPanelOpen(true); } }] : [];
  const overflow: MenuAction[] = [
    ...(find ? [{ icon: 'search', label: 'Find in guide', onPick: () => setFinding(true) }] : []),
    ...(panel.kind !== 'image' ? [{ icon: 'bookmark_add', label: 'Bookmark here', onPick: panel.onAddBookmark }] : []),
    ...aiActions,
  ];
  const progressText = <span className="percent" ref={percent} />;

  return (
    <>
    <header className={`reader-bar glass${visible && !idle ? '' : ' hidden'}`} inert={!visible || idle}>
      {!finding && <button className="icon-btn" onClick={onBack} aria-label="Back to home"><Icon name="arrow_back" /></button>}
      {finding && find ? <FindBar key={findReq?.n} {...find} initial={findReq?.q} scope={findReq?.scope} /> : (
        <div className="title"><h1>{chrome.title}</h1>{narrow ? <small>{progressText}{section && ` · ${section}`}</small> : section && <small>{section}</small>}</div>
      )}
      {!finding && !narrow && progressText}
      {find && (finding || !narrow) && <button className="icon-btn" onClick={() => (finding ? closeFind() : setFinding(true))} aria-label={finding ? 'Close find' : 'Find in guide'}><Icon name={finding ? 'close' : 'search'} /></button>}
      {!finding && !narrow && chrome.ai && <MenuButton icon="auto_awesome" label="AI" actions={aiActions} />}
      {!finding && !narrow && panel.kind !== 'image' && <button className="icon-btn" onClick={panel.onAddBookmark} aria-label="Bookmark here"><Icon name="bookmark_add" /></button>}
      {!finding && <FoldButton />}
      {!finding && narrow && overflow.length > 0 && <MenuButton icon="more_vert" label="More" actions={overflow} />}
      {!finding && <button className={`icon-btn${panelOpen ? ' on' : ''}`} onClick={() => setPanelOpen(true)} aria-label="Reader options"><Icon name="view_sidebar" /></button>}
    </header>
    <div className={`progress${visible && !idle ? '' : ' hidden'}`}><div ref={progress} /></div>
    <ScrubBar side={panel.settings.scrollbarSide} hidden={!visible || idle} scrollOnRelease={panel.settings.lowPerf} chapters={chapters} />
    {footer && (
      <nav className={`pager-bar glass${visible && !idle ? '' : ' hidden'}`} inert={!visible || idle} onClick={bounce}>
        {pager && <button className="icon-btn" disabled={!pager.prev} onClick={pager.prev} aria-label="Previous page"><Icon name="chevron_left" /></button>}
        <button className="section" disabled={!contents?.entries.length} onClick={() => setDrawerOpen(true)}><Icon name="toc" /><span>{section ?? 'Contents'}</span></button>
        {pager && <button className="icon-btn" disabled={!pager.next} onClick={pager.next} aria-label="Next page"><Icon name="chevron_right" /></button>}
      </nav>
    )}
    {drawerOpen && contents && (
      <Sheet title="Contents" docked onClose={() => setDrawerOpen(false)}>
        {(close) => <ContentsList entries={contents.entries} current={contents.current} onPick={(i) => { contents.onPick(i); close(); }} />}
      </Sheet>
    )}
    {chrome.floating && (
      <button className={`ai-fab ${panel.settings.scrollbarSide}${chrome.floating.shown && visible && !idle ? '' : ' hidden'}`} onClick={chrome.floating.onOpen} aria-label={chrome.floating.label} inert={!chrome.floating.shown || !visible || idle}>
        {chrome.floating.working ? <span className="spinner" /> : <Icon name={chrome.floating.icon} />}
      </button>
    )}
    <ReaderPanel {...extras} panel={panel} shown={panelOpen && !idle} tab={panelTab} onTab={setPanelTab} onClose={closePanel} />
    </>
  );
}
