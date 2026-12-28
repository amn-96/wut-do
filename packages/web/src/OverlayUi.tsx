import { App as AppPlugin } from '@capacitor/app';
import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Icon } from './Icon';
import { canDrawOverlays, fold, hasOtherDisplay, overlaySupported, parkPanel, requestOverlayPermission, swapAppDisplay, swapPanelDisplay, unfold, usePanelOpen } from './overlay';
import { Sheet } from './Sheet';

const HOLD_MS = 500;

/** Tap folds the app to a handle over whatever is running; hold moves the app to the other screen. Hidden off-device and while the panel shows (the panel bar folds). */
export function FoldButton() {
  const [asking, setAsking] = useState(false);
  const panelOpen = usePanelOpen();
  const timer = useRef(0);
  const held = useRef(false);

  // Back from the settings screen: a grant closes the prompt, and the notification permission (for the service's notice) is asked for next.
  useEffect(() => {
    if (!asking) return;
    const resumed = AppPlugin.addListener('resume', async () => {
      if (!(await canDrawOverlays())) return;
      setAsking(false);
      void requestOverlayPermission();
    });
    return () => { resumed.then((handle) => handle.remove()); };
  }, [asking]);

  if (!overlaySupported) return null;
  if (panelOpen) return <PanelMenu />;
  const press = () => {
    held.current = false;
    timer.current = window.setTimeout(() => { held.current = true; }, HOLD_MS);
  };
  // The swap waits for the release: moving displays mid-press leaves the button stuck in its pressed look.
  const release = async (e: React.PointerEvent<HTMLButtonElement>) => {
    clearTimeout(timer.current);
    if (!held.current || e.type !== 'pointerup') return;
    e.currentTarget.blur();
    if (await hasOtherDisplay()) void swapAppDisplay();
  };
  const tap = async () => {
    if (held.current) return;
    if ((await fold()) === 'PERMISSION_MISSING') setAsking(true);
  };
  return (
    <>
      <button className="icon-btn" onPointerDown={press} onPointerUp={release} onPointerLeave={release} onPointerCancel={release} onContextMenu={(e) => e.preventDefault()} onClick={tap} aria-label="Fold to overlay"><Icon name="picture_in_picture_alt" /></button>
      {asking && (
        <Sheet popup title="Allow overlay?" onClose={() => setAsking(false)}>
          {(close) => <>
            <p className="note">Needed to float over games.</p>
            <div className="menu-actions">
              <button className="tonal" onClick={() => close()}>Cancel</button>
              <button className="tonal on" onClick={requestOverlayPermission}>Open settings</button>
            </div>
          </>}
        </Sheet>
      )}
    </>
  );
}

/** Shown only while the app is the overlay panel (in the reader bar and on Home): a small menu to return to the app, swap screens, or fold to the handle. */
export function PanelMenu() {
  const panelOpen = usePanelOpen();
  const button = useRef<HTMLButtonElement>(null);
  const [at, setAt] = useState<DOMRect | null>(null);
  const [other, setOther] = useState(false);
  useEffect(() => { if (panelOpen) void hasOtherDisplay().then(setOther); }, [panelOpen]);
  if (!panelOpen) return null;
  const pick = (action: () => unknown) => () => { setAt(null); void action(); };
  return (
    <>
      <button ref={button} className={`icon-btn${at ? ' on' : ''}`} onClick={() => setAt(button.current!.getBoundingClientRect())} aria-label="Overlay options"><Icon name="more_vert" /></button>
      {at && createPortal(
        <div className="menu-scrim" onClick={() => setAt(null)}>
          <ul className="menu" style={{ top: at.bottom + 4, right: innerWidth - at.right }} onClick={(e) => e.stopPropagation()}>
            <li><button onClick={pick(unfold)}><Icon name="open_in_full" />Full app</button></li>
            {other && <li><button onClick={pick(swapPanelDisplay)}><Icon name="swap_horiz" />Swap screen</button></li>}
            <li><button onClick={pick(parkPanel)}><Icon name="minimize" />Hide</button></li>
          </ul>
        </div>,
        document.body,
      )}
    </>
  );
}
