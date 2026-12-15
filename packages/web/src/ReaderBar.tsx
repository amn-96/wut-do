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

/** Tap in the middle third of the reading area toggles the bar. Frames report their own taps, since those never reach the document. */
export const TAP_EVENT = 'reader-tap';

/**
 * The reader's chrome for text, paged and HTML guides: the header bar, the side options panel and the progress hairline. All of it
 * overlays the content (never pushes it, except a pinned panel, which reserves its side). The header slides away while scrolling down
 * and returns on scroll up or a center tap; the panel closes on scroll unless pinned. After `chromeHideSec` without input everything
 * unpinned hides, so no bright element stays lit on an OLED screen.
 */
export function ReaderBar({ chrome, find, extras }: { chrome: Chrome; find?: FindProps; extras?: PanelExtras }) {
  const { mode, onBack, panel } = chrome;
  const { panelPinned: pinned, panelSide: side, chromeHideSec } = panel.settings;
  const [visible, setVisible] = useState(mode !== 'hide');
  const [finding, setFinding] = useState(false);
  const [panelOpen, setPanelOpen] = useState(false);
  const progress = useRef<HTMLDivElement>(null);
  const wokeAt = useRef(0);
  const panelUsedAt = useRef(0);
  const idle = useIdle(chromeHideSec, () => { wokeAt.current = Date.now(); });
  const closeFind = () => { setFinding(false); find?.onQuery(''); };
  const closePanel = () => setPanelOpen(false);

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
      progress.current?.style.setProperty('transform', `scaleX(${max > 0 ? y / max : 0})`);
      // Changing text size re-scrolls the page; that must not close the panel being used.
      if (Date.now() - panelUsedAt.current > 800) setPanelOpen(false);
      if (mode !== 'auto' || Math.abs(y - last) < 6) return;
      setVisible(finding || y < last || y < 44);
      last = y;
    };
    const onTap = (x: number) => {
      if (Date.now() - wokeAt.current < 500) return;
      if (mode !== 'always' && x > 1 / 3 && x < 2 / 3) setVisible((v) => !v);
    };
    const onClick = (e: MouseEvent) => { if (!(e.target as Element).closest('a, button, input, select, summary, header, aside, img')) onTap(e.clientX / innerWidth); };
    const onFrameTap = (e: Event) => onTap((e as CustomEvent<number>).detail);
    window.addEventListener('scroll', onScroll, { passive: true });
    document.addEventListener('click', onClick);
    window.addEventListener(TAP_EVENT, onFrameTap);
    return () => { window.removeEventListener('scroll', onScroll); document.removeEventListener('click', onClick); window.removeEventListener(TAP_EVENT, onFrameTap); };
  }, [mode, finding]);

  useEffect(() => { if (idle) setPanelOpen(false); }, [idle]);

  // A pinned panel takes room from the text; frames only re-measure on window resize.
  useEffect(() => { requestAnimationFrame(() => window.dispatchEvent(new Event('resize'))); }, [pinned, side]);

  const latest = useRef({ finding, panelOpen, onBack, closeFind });
  latest.current = { finding, panelOpen, onBack, closeFind };
  useEffect(() => {
    const back = AppPlugin.addListener('backButton', () => {
      if (document.querySelector('.scrim')) return;
      if (latest.current.finding) latest.current.closeFind();
      else if (latest.current.panelOpen) closePanel();
      else latest.current.onBack();
    });
    return () => { back.then((h) => h.remove()); };
  }, []);

  return (
    <>
    <header className={`reader-bar${visible && !idle ? '' : ' hidden'}`} inert={!visible || idle}>
      <button className="icon-btn" onClick={onBack} aria-label="Back to home"><Icon name="arrow_back" /></button>
      {finding && find ? <FindBar {...find} /> : <h1>{chrome.title}</h1>}
      {find && <button className="icon-btn" onClick={() => (finding ? closeFind() : setFinding(true))} aria-label={finding ? 'Close find' : 'Find in guide'}><Icon name={finding ? 'close' : 'search'} /></button>}
      {!finding && !pinned && <button className="icon-btn" onClick={() => setPanelOpen(true)} aria-label="Reader options"><Icon name="tune" /></button>}
    </header>
    <ReaderPanel {...extras} panel={panel} shown={pinned || (panelOpen && !idle)} onClose={closePanel} onUse={() => { panelUsedAt.current = Date.now(); }} />
    <div className={`progress${idle ? ' hidden' : ''}`} ref={progress} />
    </>
  );
}
