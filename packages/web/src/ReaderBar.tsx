import { App as AppPlugin } from '@capacitor/app';
import { type ReactNode, useEffect, useRef, useState } from 'react';
import { FindBar } from './FindBar';
import { Icon } from './Icon';
import type { Settings } from './settings';

export interface FindProps { total: number; index: number; onQuery: (q: string) => void; onStep: (delta: 1 | -1) => void }

/** What every reader shares: the title, how to leave, bar behavior, and the text-size/bookmark buttons. */
export interface Chrome { title: string; onBack: () => void; mode: Settings['readerBar']; controls: ReactNode }

/** Tap in the middle third of the reading area toggles the bar. Frames report their own taps, since those never reach the document. */
export const TAP_EVENT = 'reader-tap';

/**
 * The single reader bar for text, paged and HTML guides. It overlays the content (never pushes it), slides away while scrolling
 * down, and returns on scroll up or a center tap. A hairline at the top edge shows reading progress while it is hidden.
 */
export function ReaderBar({ chrome, find, actions }: { chrome: Chrome; find?: FindProps; actions?: ReactNode }) {
  const { mode, onBack } = chrome;
  const [visible, setVisible] = useState(mode !== 'hide');
  const [finding, setFinding] = useState(false);
  const progress = useRef<HTMLDivElement>(null);
  const closeFind = () => { setFinding(false); find?.onQuery(''); };

  useEffect(() => {
    let last = window.scrollY;
    const onScroll = () => {
      const y = window.scrollY;
      const max = document.documentElement.scrollHeight - innerHeight;
      progress.current?.style.setProperty('transform', `scaleX(${max > 0 ? y / max : 0})`);
      if (mode !== 'auto' || Math.abs(y - last) < 6) return;
      setVisible(finding || y < last || y < 44);
      last = y;
    };
    const onTap = (x: number) => { if (mode !== 'always' && x > 1 / 3 && x < 2 / 3) setVisible((v) => !v); };
    const onClick = (e: MouseEvent) => { if (!(e.target as Element).closest('a, button, input, select, summary, header, img')) onTap(e.clientX / innerWidth); };
    const onFrameTap = (e: Event) => onTap((e as CustomEvent<number>).detail);
    window.addEventListener('scroll', onScroll, { passive: true });
    document.addEventListener('click', onClick);
    window.addEventListener(TAP_EVENT, onFrameTap);
    return () => { window.removeEventListener('scroll', onScroll); document.removeEventListener('click', onClick); window.removeEventListener(TAP_EVENT, onFrameTap); };
  }, [mode, finding]);

  const latest = useRef({ finding, onBack, closeFind });
  latest.current = { finding, onBack, closeFind };
  useEffect(() => {
    const back = AppPlugin.addListener('backButton', () => {
      if (document.querySelector('.scrim')) return;
      if (latest.current.finding) latest.current.closeFind(); else latest.current.onBack();
    });
    return () => { back.then((h) => h.remove()); };
  }, []);

  return (
    <>
    <header className={`reader-bar${visible ? '' : ' hidden'}`} inert={!visible}>
      <button className="icon-btn" onClick={onBack} aria-label="Back to guides"><Icon name="arrow_back" /></button>
      {finding && find ? <FindBar {...find} /> : <h1>{chrome.title}</h1>}
      {find && <button className="icon-btn" onClick={() => (finding ? closeFind() : setFinding(true))} aria-label={finding ? 'Close find' : 'Find in guide'}><Icon name={finding ? 'close' : 'search'} /></button>}
      {!finding && <>{actions}{chrome.controls}</>}
    </header>
    <div className="progress" ref={progress} />
    </>
  );
}
