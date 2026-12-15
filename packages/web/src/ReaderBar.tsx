import { App as AppPlugin } from '@capacitor/app';
import { useEffect, useRef, useState } from 'react';
import { useIdle } from './burnin';
import { FindBar } from './FindBar';
import { Icon } from './Icon';
import { type PanelExtras, type PanelProps, ReaderPanel } from './ReaderPanel';
import type { Settings } from './settings';

export interface FindProps { total: number; index: number; onQuery: (q: string) => void; onStep: (delta: 1 | -1) => void }

/** What every reader shares: the title, how to leave, bar behavior, and what the options panel needs. */
export interface Chrome { title: string; onBack: () => void; mode: Settings['readerBar']; panel: PanelProps }

/** A tap on the reading area toggles the bar. Frames report their own taps, since those never reach the document. */
export const TAP_EVENT = 'reader-tap';

/**
 * The reader's chrome for text, paged and HTML guides: the header bar, the side options panel and the progress hairline. All of it
 * overlays the content (never pushes it). The header slides away while scrolling down
 * and returns on scroll up or a tap, like a media player; the panel closes on scroll. After `chromeHideSec` without input everything
 * hides, so no bright element stays lit on an OLED screen.
 */
export function ReaderBar({ chrome, find, extras }: { chrome: Chrome; find?: FindProps; extras?: PanelExtras }) {
  const { mode, onBack, panel } = chrome;
  const { chromeHideSec } = panel.settings;
  const [visible, setVisible] = useState(mode !== 'hide');
  const [finding, setFinding] = useState(false);
  const [panelOpen, setPanelOpen] = useState(false);
  const progress = useRef<HTMLDivElement>(null);
  const percent = useRef<HTMLSpanElement>(null);
  const wokeAt = useRef(0);
  const panelUsedAt = useRef(0);
  const idle = useIdle(chromeHideSec, () => { wokeAt.current = Date.now(); });
  const closeFind = () => { setFinding(false); find?.onQuery(''); };
  const closePanel = () => setPanelOpen(false);
  const section = extras?.contents?.entries[extras.contents.current]?.label;

  // Reading scrollHeight inside a scroll handler forces a layout every frame (virtualized text mutates the DOM as it scrolls), so track it on resize.
  const maxScroll = useRef(0);
  useEffect(() => {
    const measure = () => { maxScroll.current = document.documentElement.scrollHeight - innerHeight; };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(document.body);
    window.addEventListener('resize', measure);
    return () => { observer.disconnect(); window.removeEventListener('resize', measure); };
  }, []);

  useEffect(() => {
    let last = window.scrollY;
    const onScroll = () => {
      const y = window.scrollY;
      const max = maxScroll.current;
      const frac = max > 0 ? Math.min(1, y / max) : 0;
      progress.current?.style.setProperty('transform', `scaleX(${frac})`);
      if (percent.current) percent.current.textContent = `${Math.round(frac * 100)}%`;
      // Changing text size re-scrolls the page; that must not close the panel being used.
      if (Date.now() - panelUsedAt.current > 800) setPanelOpen(false);
      if (mode !== 'auto' || Math.abs(y - last) < 6) return;
      setVisible(finding || y < last || y < 44);
      last = y;
    };
    const onTap = () => {
      if (Date.now() - wokeAt.current < 500) return;
      if (mode !== 'always') setVisible((v) => !v);
    };
    const onClick = (e: MouseEvent) => { if (!(e.target as Element).closest('a, button, input, select, summary, header, aside, img, .lightbox, .panel-scrim')) onTap(); };
    const onFrameTap = () => onTap();
    window.addEventListener('scroll', onScroll, { passive: true });
    document.addEventListener('click', onClick);
    window.addEventListener(TAP_EVENT, onFrameTap);
    return () => { window.removeEventListener('scroll', onScroll); document.removeEventListener('click', onClick); window.removeEventListener(TAP_EVENT, onFrameTap); };
  }, [mode, finding]);

  useEffect(() => { if (idle) setPanelOpen(false); }, [idle]);

  const latest = useRef({ finding, panelOpen, onBack, closeFind });
  latest.current = { finding, panelOpen, onBack, closeFind };
  useEffect(() => {
    const back = AppPlugin.addListener('backButton', () => {
      if (document.querySelector('.scrim, .lightbox')) return;
      if (latest.current.finding) latest.current.closeFind();
      else if (latest.current.panelOpen) closePanel();
      else latest.current.onBack();
    });
    return () => { back.then((h) => h.remove()); };
  }, []);

  return (
    <>
    <header className={`reader-bar glass${visible && !idle ? '' : ' hidden'}`} inert={!visible || idle}>
      <button className="icon-btn" onClick={onBack} aria-label="Back to home"><Icon name="arrow_back" /></button>
      {finding && find ? <FindBar {...find} /> : (
        <div className="title"><h1>{chrome.title}</h1>{section && <small>{section}</small>}</div>
      )}
      {!finding && <span className="percent" ref={percent}>0%</span>}
      {find && <button className="icon-btn" onClick={() => (finding ? closeFind() : setFinding(true))} aria-label={finding ? 'Close find' : 'Find in guide'}><Icon name={finding ? 'close' : 'search'} /></button>}
      {!finding && panel.kind !== 'image' && <button className="icon-btn" onClick={panel.onAddBookmark} aria-label="Bookmark here"><Icon name="bookmark_add" /></button>}
      {!finding && <button className={`icon-btn${panelOpen ? ' on' : ''}`} onClick={() => setPanelOpen(true)} aria-label="Reader options"><Icon name="view_sidebar" /></button>}
      <div className={`progress${idle ? ' hidden' : ''}`}><div ref={progress} /></div>
    </header>
    <ReaderPanel {...extras} panel={panel} shown={panelOpen && !idle} onClose={closePanel} onUse={() => { panelUsedAt.current = Date.now(); }} />
    </>
  );
}
